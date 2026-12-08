import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import {
  DB,
  type Database,
  type Executor,
  one,
  rows,
} from '../../platform/db/database.js';
import { newId } from '../../platform/ids.js';
import {
  interestNormalizedKey,
  normalizeKey,
  similarity,
  slugify,
} from '../../platform/normalize.js';
import { pgArray } from '../../platform/pg-array.js';

export type InterestTag = {
  id: string;
  name: string;
  slug: string;
  kind: 'parent' | 'sub';
  parentId: string | null;
  source: 'system' | 'user';
  reviewStatus: 'approved' | 'pending' | 'rejected';
  usageCount: number;
};

export type InterestSearch = {
  matches: InterestTag[];
  suggestions: InterestTag[];
  canCreate: boolean;
  createPreview: string;
};

type CatalogRow = {
  id: string;
  name: string;
  slug: string;
  kind: 'parent' | 'sub';
  parentId: string | null;
  source: 'system' | 'user';
  reviewStatus: 'approved' | 'pending' | 'rejected';
  usageCount: number;
  normalizedKey: string;
};

const toTag = (r: CatalogRow): InterestTag => ({
  id: r.id,
  name: r.name,
  slug: r.slug,
  kind: r.kind,
  parentId: r.parentId,
  source: r.source,
  reviewStatus: r.reviewStatus,
  usageCount: Number(r.usageCount),
});

/** Curated parents + subs. Seeded once; user tags layer on top. */
export const SYSTEM_INTEREST_TREE: {
  name: string;
  subs: string[];
}[] = [
  {
    name: 'Food',
    subs: [
      'Street food',
      'Filter coffee',
      'Cooking',
      'Biryani',
      'Dosa',
      'South Indian',
      'Momos',
      'Cafe',
    ],
  },
  {
    name: 'Sports',
    subs: ['Badminton', 'Football', 'Running', 'Cycling'],
  },
  {
    name: 'Outdoors',
    subs: ['Trekking', 'Travel', 'Cycling'],
  },
  {
    name: 'Games',
    subs: ['Board games', 'Chess', 'Gaming'],
  },
  {
    name: 'Creativity',
    subs: ['Photography', 'Pottery', 'Design', 'Dance'],
  },
  {
    name: 'Music',
    subs: ['Live music', 'K-pop', 'Stand-up comedy'],
  },
  {
    name: 'Wellness',
    subs: ['Yoga', 'Meditation'],
  },
  {
    name: 'Learning',
    subs: ['Reading', 'Languages', 'Startups'],
  },
  {
    name: 'Entertainment',
    subs: ['Movies', 'BL', 'Dating'],
  },
];

@Injectable()
export class InterestsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async ensureSystemCatalog(ex: Executor = this.db) {
    for (const branch of SYSTEM_INTEREST_TREE) {
      const parent = await this.createOrResolve(
        { name: branch.name, kind: 'parent' },
        null,
        { source: 'system', reviewStatus: 'approved', ex },
      );
      for (const sub of branch.subs) {
        await this.createOrResolve(
          { name: sub, parentId: parent.id, kind: 'sub' },
          null,
          { source: 'system', reviewStatus: 'approved', ex },
        );
      }
    }
  }

  async tree(): Promise<{ parent: InterestTag; children: InterestTag[] }[]> {
    const all = await rows<CatalogRow>(
      this.db,
      sql`SELECT id, name, slug, kind, parent_id AS "parentId", source,
                 review_status AS "reviewStatus", usage_count AS "usageCount",
                 normalized_key AS "normalizedKey"
          FROM profile.interest_catalog
          WHERE review_status <> 'rejected'
          ORDER BY kind ASC, usage_count DESC, name ASC`,
    );
    const parents = all.filter((r) => r.kind === 'parent').map(toTag);
    const byParent = new Map<string, InterestTag[]>();
    for (const r of all) {
      if (r.kind !== 'sub' || !r.parentId) continue;
      const list = byParent.get(r.parentId) ?? [];
      list.push(toTag(r));
      byParent.set(r.parentId, list);
    }
    return parents.map((parent) => ({
      parent,
      children: byParent.get(parent.id) ?? [],
    }));
  }

  async search(q: string, parentId?: string): Promise<InterestSearch> {
    const preview = q.trim().slice(0, 40);
    const key = normalizeKey(preview);
    if (!key) {
      const popular = await this.listPopular(parentId);
      return {
        matches: popular,
        suggestions: [],
        canCreate: false,
        createPreview: '',
      };
    }

    let parentKey: string | null = null;
    if (parentId) {
      const p = await this.byId(parentId);
      parentKey = p ? normalizeKey(p.name) : null;
    }
    const targetKey = interestNormalizedKey(preview, parentKey);

    const candidates = await rows<CatalogRow>(
      this.db,
      sql`SELECT id, name, slug, kind, parent_id AS "parentId", source,
                 review_status AS "reviewStatus", usage_count AS "usageCount",
                 normalized_key AS "normalizedKey"
          FROM profile.interest_catalog
          WHERE review_status <> 'rejected'
            AND (${parentId ?? null}::uuid IS NULL OR parent_id = ${parentId ?? null} OR id = ${parentId ?? null})
          ORDER BY usage_count DESC, name ASC
          LIMIT 400`,
    );

    const matches: InterestTag[] = [];
    const suggestions: InterestTag[] = [];
    let exact = false;
    for (const r of candidates) {
      const tag = toTag(r);
      if (r.normalizedKey === targetKey || normalizeKey(r.name) === key) {
        matches.push(tag);
        exact = true;
        continue;
      }
      if (
        r.name.toLowerCase().startsWith(key) ||
        r.normalizedKey.includes(key)
      ) {
        matches.push(tag);
        continue;
      }
      if (similarity(r.name, preview) > 0.35) suggestions.push(tag);
    }

    matches.sort((a, b) => b.usageCount - a.usageCount);
    suggestions.sort(
      (a, b) => similarity(b.name, preview) - similarity(a.name, preview),
    );

    return {
      matches: matches.slice(0, 20),
      suggestions: suggestions.filter((s) => !matches.some((m) => m.id === s.id)).slice(0, 5),
      canCreate: !exact && preview.length >= 1,
      createPreview: preview,
    };
  }

  async createOrResolve(
    input: { name: string; parentId?: string | null; kind?: 'parent' | 'sub' },
    userId: string | null,
    opts: {
      source?: 'system' | 'user';
      reviewStatus?: 'approved' | 'pending' | 'rejected';
      ex?: Executor;
    } = {},
  ): Promise<InterestTag> {
    const ex = opts.ex ?? this.db;
    const name = input.name.trim().slice(0, 40);
    const kind =
      input.kind ?? (input.parentId ? 'sub' : 'parent');
    if (kind === 'sub' && !input.parentId) {
      throw new Error('Sub-interest requires parentId');
    }

    let parentKey: string | null = null;
    if (input.parentId) {
      const parent = await this.byId(input.parentId, ex);
      if (!parent || parent.kind !== 'parent') {
        throw new Error('Invalid parent interest');
      }
      parentKey = normalizeKey(parent.name);
    }

    const normalized = interestNormalizedKey(name, parentKey);
    const existing = await one<CatalogRow>(
      ex,
      sql`SELECT id, name, slug, kind, parent_id AS "parentId", source,
                 review_status AS "reviewStatus", usage_count AS "usageCount",
                 normalized_key AS "normalizedKey"
          FROM profile.interest_catalog WHERE normalized_key = ${normalized}`,
    );
    if (existing) {
      if (existing.reviewStatus === 'rejected') {
        // Revive rejected only for system seed; otherwise return as-is for resolve transparency.
        if (opts.source === 'system') {
          await ex.execute(
            sql`UPDATE profile.interest_catalog SET review_status = 'approved', updated_at = now() WHERE id = ${existing.id}`,
          );
          return { ...toTag(existing), reviewStatus: 'approved' };
        }
      }
      return toTag(existing);
    }

    const id = newId();
    const baseSlug = slugify(name);
    const slug =
      kind === 'sub' && parentKey
        ? `${slugify(parentKey)}-${baseSlug}`.slice(0, 64)
        : baseSlug;
    const source = opts.source ?? (userId ? 'user' : 'system');
    const reviewStatus =
      opts.reviewStatus ?? (source === 'system' ? 'approved' : 'pending');

    await ex.execute(sql`
      INSERT INTO profile.interest_catalog
        (id, slug, name, normalized_key, parent_id, kind, source, created_by, review_status)
      VALUES
        (${id}, ${slug}, ${name}, ${normalized}, ${input.parentId ?? null}, ${kind},
         ${source}, ${userId}, ${reviewStatus})
      ON CONFLICT (normalized_key) DO NOTHING`);

    const row =
      (await one<CatalogRow>(
        ex,
        sql`SELECT id, name, slug, kind, parent_id AS "parentId", source,
                   review_status AS "reviewStatus", usage_count AS "usageCount",
                   normalized_key AS "normalizedKey"
            FROM profile.interest_catalog WHERE normalized_key = ${normalized}`,
      )) ??
      (await one<CatalogRow>(
        ex,
        sql`SELECT id, name, slug, kind, parent_id AS "parentId", source,
                   review_status AS "reviewStatus", usage_count AS "usageCount",
                   normalized_key AS "normalizedKey"
            FROM profile.interest_catalog WHERE id = ${id}`,
      ));
    if (!row) throw new Error('Failed to create interest');
    return toTag(row);
  }

  async byId(id: string, ex: Executor = this.db) {
    const r = await one<CatalogRow>(
      ex,
      sql`SELECT id, name, slug, kind, parent_id AS "parentId", source,
                 review_status AS "reviewStatus", usage_count AS "usageCount",
                 normalized_key AS "normalizedKey"
          FROM profile.interest_catalog WHERE id = ${id}`,
    );
    return r ? toTag(r) : null;
  }

  async forUsers(
    userIds: string[],
    ex: Executor = this.db,
  ): Promise<Map<string, InterestTag[]>> {
    const map = new Map<string, InterestTag[]>();
    if (!userIds.length) return map;
    const list = await rows<CatalogRow & { userId: string }>(
      ex,
      sql`SELECT ui.user_id AS "userId", c.id, c.name, c.slug, c.kind, c.parent_id AS "parentId",
                 c.source, c.review_status AS "reviewStatus", c.usage_count AS "usageCount",
                 c.normalized_key AS "normalizedKey"
          FROM profile.user_interests ui
          JOIN profile.interest_catalog c ON c.id = ui.interest_id
          WHERE ui.user_id = ANY(${pgArray(userIds)}::uuid[])
            AND c.review_status <> 'rejected'`,
    );
    for (const r of list) {
      const arr = map.get(r.userId) ?? [];
      arr.push(toTag(r));
      map.set(r.userId, arr);
    }
    return map;
  }

  /** Replace a user's interest set and sync denormalized label array. */
  async setUserInterests(
    userId: string,
    interestIds: string[],
    ex: Executor = this.db,
  ) {
    const unique = [...new Set(interestIds)].slice(0, 20);
    const tags = (
      await Promise.all(unique.map((id) => this.byId(id, ex)))
    ).filter((t): t is InterestTag => !!t && t.reviewStatus !== 'rejected');

    await ex.execute(
      sql`DELETE FROM profile.user_interests WHERE user_id = ${userId}`,
    );
    for (const t of tags) {
      await ex.execute(
        sql`INSERT INTO profile.user_interests (user_id, interest_id) VALUES (${userId}, ${t.id})
            ON CONFLICT DO NOTHING`,
      );
      await ex.execute(
        sql`UPDATE profile.interest_catalog SET usage_count = usage_count + 1, updated_at = now() WHERE id = ${t.id}`,
      );
    }
    const labels = tags.map((t) => t.name);
    await ex.execute(
      sql`UPDATE profile.profiles SET interests = ${pgArray(labels)}::text[], updated_at = now() WHERE user_id = ${userId}`,
    );
    return tags;
  }

  /** Resolve free-form labels (legacy onboarding) into catalog ids. */
  async resolveLabels(
    labels: string[],
    userId: string | null,
    ex: Executor = this.db,
  ) {
    const tags: InterestTag[] = [];
    for (const label of labels) {
      const name = label.trim();
      if (!name) continue;
      const key = normalizeKey(name);
      // Prefer an existing row with the same display name (parent or sub).
      const existing = await one<CatalogRow>(
        ex,
        sql`SELECT id, name, slug, kind, parent_id AS "parentId", source,
                   review_status AS "reviewStatus", usage_count AS "usageCount",
                   normalized_key AS "normalizedKey"
            FROM profile.interest_catalog
            WHERE review_status <> 'rejected'
              AND (normalized_key = ${key} OR normalized_key LIKE ${'%:' + key}
                   OR lower(name) = ${key})
            ORDER BY CASE WHEN kind = 'sub' THEN 0 ELSE 1 END, usage_count DESC
            LIMIT 1`,
      );
      if (existing) {
        tags.push(toTag(existing));
        continue;
      }
      tags.push(
        await this.createOrResolve({ name, kind: 'parent' }, userId, { ex }),
      );
    }
    return tags;
  }

  private async listPopular(parentId?: string) {
    const list = await rows<CatalogRow>(
      this.db,
      sql`SELECT id, name, slug, kind, parent_id AS "parentId", source,
                 review_status AS "reviewStatus", usage_count AS "usageCount",
                 normalized_key AS "normalizedKey"
          FROM profile.interest_catalog
          WHERE review_status <> 'rejected'
            AND (${parentId ?? null}::uuid IS NULL OR parent_id = ${parentId ?? null} OR (kind = 'parent' AND ${parentId ?? null}::uuid IS NULL))
          ORDER BY usage_count DESC, name ASC
          LIMIT 40`,
    );
    return list.map(toTag);
  }
}
