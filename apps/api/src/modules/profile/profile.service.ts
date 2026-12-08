import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';

import {
  DB,
  type Database,
  type Executor,
  one,
  rows,
} from '../../platform/db/database.js';
import { computeMatch } from '../../platform/match.js';
import { OutboxBus } from '../../platform/outbox/outbox.js';
import { pgArray } from '../../platform/pg-array.js';
import { PlacesService } from '../location/places.service.js';
import { SafetyService } from '../safety/safety.module.js';
import { InterestsService } from './interests.service.js';

export { pgArray };

export const AVATAR_COLORS = [
  'lime',
  'pink',
  'cyan',
  'orange',
  'yellow',
  'violet',
  'mint',
  'red',
] as const;

export type Badges = { phone: boolean; photo: boolean; id: boolean };

export type PrivacySettings = {
  discoverable: boolean;
  showAge: boolean;
  showDistance: boolean;
  whoCanMessage: 'everyone' | 'verified' | 'nobody';
  activityHistory: 'public' | 'connections' | 'private';
  showOnMap: boolean;
};

/** What other people may see. Never contains phone, birth year, exact location or verification data. */
export type PublicUser = {
  id: string;
  name: string;
  age?: number;
  bio: string;
  city: string;
  avatarColor: string;
  photoUrl?: string;
  interests: string[];
  badges: Badges;
  stats: { hosted: number; attended: number; reliability: number };
  joinedLabel: string;
  lastActiveMins: number;
};

/** Compact card used inside activities, chats and lists. */
export type UserSummary = Pick<
  PublicUser,
  'id' | 'name' | 'avatarColor' | 'photoUrl'
> & { verified: boolean };

type Row = {
  id: string;
  name: string;
  bio: string;
  city: string;
  avatarColor: string;
  photoUrl: string | null;
  interests: string[];
  age: number | null;
  showAge: boolean;
  phone: boolean;
  photo: boolean;
  idv: boolean;
  hosted: number | null;
  attended: number | null;
  reliability: number | null;
  createdAt: string | Date;
  lastSeenAt: string | Date;
};

const SELECT_PUBLIC = sql`
  SELECT u.id, p.display_name AS name, p.bio, p.city, p.avatar_color AS "avatarColor", p.photo_url AS "photoUrl",
         p.interests, a.age, s.show_age AS "showAge",
         coalesce(b.phone, false) AS phone, coalesce(b.photo, false) AS photo, coalesce(b.id, false) AS idv,
         st.hosted, st.attended, st.reliability, u.created_at AS "createdAt", p.last_seen_at AS "lastSeenAt"
  FROM identity.users u
  JOIN profile.profiles p ON p.user_id = u.id
  JOIN profile.privacy_settings s ON s.user_id = u.id
  LEFT JOIN identity.ages a ON a.user_id = u.id
  LEFT JOIN verification.badges b ON b.user_id = u.id
  LEFT JOIN activity.user_stats st ON st.user_id = u.id`;

function toPublic(r: Row): PublicUser {
  const created = new Date(r.createdAt);
  return {
    id: r.id,
    name: r.name,
    age: r.showAge && r.age != null ? r.age : undefined,
    bio: r.bio,
    city: r.city,
    avatarColor: r.avatarColor,
    photoUrl: r.photoUrl ?? undefined,
    interests: r.interests ?? [],
    badges: { phone: r.phone, photo: r.photo, id: r.idv },
    stats: {
      hosted: r.hosted ?? 0,
      attended: r.attended ?? 0,
      reliability: r.reliability ?? 100,
    },
    joinedLabel: `Joined ${created.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}`,
    lastActiveMins: Math.max(
      0,
      Math.round((Date.now() - new Date(r.lastSeenAt).getTime()) / 60_000),
    ),
  };
}

@Injectable()
export class ProfileService implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(SafetyService) private readonly safety: SafetyService,
    @Inject(OutboxBus) private readonly bus: OutboxBus,
    @Inject(InterestsService) private readonly interests: InterestsService,
    @Inject(PlacesService) private readonly places: PlacesService,
  ) {}

  onModuleInit() {
    // Deleted accounts disappear from discovery immediately; the purge job erases them after 30 days.
    this.bus.on('account.deleted', async ({ userId }, { tx }) => {
      await tx.execute(
        sql`UPDATE profile.privacy_settings SET discoverable = false, show_on_map = false WHERE user_id = ${userId}`,
      );
    });
  }

  /** Called by identity inside the sign-up transaction. */
  async createDefaults(tx: Executor, userId: string) {
    await tx.execute(
      sql`INSERT INTO profile.profiles (user_id) VALUES (${userId})`,
    );
    await tx.execute(
      sql`INSERT INTO profile.privacy_settings (user_id) VALUES (${userId})`,
    );
  }

  async touch(userId: string) {
    await this.db.execute(
      sql`UPDATE profile.profiles SET last_seen_at = now() WHERE user_id = ${userId}`,
    );
  }

  async me(userId: string, ex: Executor = this.db) {
    const r = await one<
      Row &
        PrivacyRow & {
          birthYear: number | null;
          onboardedAt: string | null;
          status: string;
        }
    >(
      ex,
      sql`SELECT x.*, pa.birth_year AS "birthYear", p.onboarded_at AS "onboardedAt", u.status,
                 s.discoverable, s.show_distance AS "showDistance", s.who_can_message AS "whoCanMessage",
                 s.activity_history AS "activityHistory", s.show_on_map AS "showOnMap"
          FROM (${SELECT_PUBLIC} WHERE u.id = ${userId}) x
          JOIN identity.users u ON u.id = x.id
          JOIN profile.profiles p ON p.user_id = x.id
          JOIN profile.privacy_settings s ON s.user_id = x.id
          LEFT JOIN identity.private_attributes pa ON pa.user_id = x.id`,
    );
    if (!r || r.status === 'deleted')
      throw new NotFoundException('Account not found');
    const pub = toPublic(r);
    return {
      id: pub.id,
      name: pub.name,
      birthYear: r.birthYear ?? undefined,
      bio: pub.bio,
      city: pub.city,
      avatarColor: pub.avatarColor,
      photoUrl: pub.photoUrl,
      interests: pub.interests,
      badges: pub.badges,
      stats: pub.stats,
      onboarded: !!r.onboardedAt,
      privacy: privacyFrom(r),
    };
  }

  async publicProfile(viewerId: string, userId: string) {
    if (
      viewerId !== userId &&
      (await this.safety.isBlockedEitherWay(viewerId, userId))
    )
      throw new NotFoundException('Profile unavailable');
    const r = await one<Row & { status: string; whoCanMessage: string }>(
      this.db,
      sql`SELECT x.*, u.status, s.who_can_message AS "whoCanMessage"
          FROM (${SELECT_PUBLIC} WHERE u.id = ${userId}) x
          JOIN identity.users u ON u.id = x.id
          JOIN profile.privacy_settings s ON s.user_id = x.id`,
    );
    if (!r || r.status !== 'active')
      throw new NotFoundException('Profile unavailable');
    const viewerBadges = await this.badges(viewerId);
    const canMessage =
      r.whoCanMessage === 'everyone' ||
      (r.whoCanMessage === 'verified' &&
        (viewerBadges.photo || viewerBadges.id)) ||
      (await this.shareActivity(viewerId, userId));
    const match = await this.matchAgainst(viewerId, userId);
    const placeMap = await this.places.forUsers([userId]);
    const places = (placeMap.get(userId) ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      area: p.area,
    }));
    return { ...toPublic(r), canMessage, ...match, places };
  }

  async matchAgainst(viewerId: string, otherId: string) {
    const [interestMap, placeMap] = await Promise.all([
      this.interests.forUsers([viewerId, otherId]),
      this.places.forUsers([viewerId, otherId]),
    ]);
    return computeMatch(
      interestMap.get(viewerId) ?? [],
      interestMap.get(otherId) ?? [],
      placeMap.get(viewerId) ?? [],
      placeMap.get(otherId) ?? [],
    );
  }

  /** Public cards for many users at once. Missing / deleted / blocked users are omitted. */
  async publicUsers(
    ids: string[],
    viewerId: string,
    ex: Executor = this.db,
  ): Promise<Map<string, PublicUser>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const hidden = new Set(await this.safety.hiddenFrom(viewerId, ex));
    const list = await rows<Row>(
      ex,
      sql`${SELECT_PUBLIC} WHERE u.id = ANY(${pgArray(unique)}::uuid[]) AND u.status = 'active'`,
    );
    return new Map(
      list
        .filter((r) => !hidden.has(r.id) || r.id === viewerId)
        .map((r) => [r.id, toPublic(r)]),
    );
  }

  async summaries(
    ids: string[],
    viewerId: string,
    ex: Executor = this.db,
  ): Promise<UserSummary[]> {
    const map = await this.publicUsers(ids, viewerId, ex);
    return ids.flatMap((id) => {
      const u = map.get(id);
      return u
        ? [
            {
              id: u.id,
              name: u.name,
              avatarColor: u.avatarColor,
              photoUrl: u.photoUrl,
              verified: u.badges.photo || u.badges.id,
            },
          ]
        : [];
    });
  }

  async badges(userId: string, ex: Executor = this.db): Promise<Badges> {
    const r = await one<{ phone: boolean; photo: boolean; id: boolean }>(
      ex,
      sql`SELECT phone, photo, id FROM verification.badges WHERE user_id = ${userId}`,
    );
    return { phone: !!r?.phone, photo: !!r?.photo, id: !!r?.id };
  }

  async privacy(
    userId: string,
    ex: Executor = this.db,
  ): Promise<PrivacySettings> {
    const r = await one<PrivacyRow>(
      ex,
      sql`SELECT discoverable, show_age AS "showAge", show_distance AS "showDistance", who_can_message AS "whoCanMessage",
                 activity_history AS "activityHistory", show_on_map AS "showOnMap"
          FROM profile.privacy_settings WHERE user_id = ${userId}`,
    );
    if (!r) throw new NotFoundException();
    return privacyFrom(r);
  }

  async updateProfile(
    userId: string,
    input: {
      name?: string;
      bio?: string;
      interests?: string[];
      interestIds?: string[];
      placeIds?: string[];
      avatarColor?: string;
      birthYear?: number;
    },
  ) {
    await this.db.transaction(async (tx) => {
      if (input.birthYear !== undefined) {
        const existing = await one<{ birthYear: number | null }>(
          tx,
          sql`SELECT birth_year AS "birthYear" FROM identity.private_attributes WHERE user_id = ${userId}`,
        );
        if (
          existing?.birthYear != null &&
          existing.birthYear !== input.birthYear
        )
          throw new ForbiddenException(
            'Birth year can only be set once. Contact support to correct it.',
          );
        await tx.execute(
          sql`INSERT INTO identity.private_attributes (user_id, birth_year) VALUES (${userId}, ${input.birthYear})
              ON CONFLICT (user_id) DO UPDATE SET birth_year = excluded.birth_year`,
        );
      }

      if (input.interestIds?.length) {
        await this.interests.setUserInterests(userId, input.interestIds, tx);
      } else if (input.interests?.length) {
        const tags = await this.interests.resolveLabels(
          input.interests,
          userId,
          tx,
        );
        await this.interests.setUserInterests(
          userId,
          tags.map((t) => t.id),
          tx,
        );
      }

      if (input.placeIds) {
        await this.places.setUserPlaces(userId, input.placeIds, null, tx);
      }

      await tx.execute(sql`
        UPDATE profile.profiles SET
          display_name = coalesce(${input.name ?? null}, display_name),
          bio          = coalesce(${input.bio ?? null}, bio),
          avatar_color = coalesce(${input.avatarColor ?? null}, avatar_color),
          updated_at   = now()
        WHERE user_id = ${userId}`);
      // Onboarding completes once the essentials are present.
      await tx.execute(sql`
        UPDATE profile.profiles p SET onboarded_at = now()
        WHERE p.user_id = ${userId} AND p.onboarded_at IS NULL AND length(p.display_name) >= 2
          AND cardinality(p.interests) >= 3
          AND EXISTS (SELECT 1 FROM identity.private_attributes a WHERE a.user_id = p.user_id AND a.birth_year IS NOT NULL)`);
    });
    return this.me(userId);
  }

  async updatePrivacy(userId: string, input: Partial<PrivacySettings>) {
    await this.db.execute(sql`
      UPDATE profile.privacy_settings SET
        discoverable     = coalesce(${input.discoverable ?? null}::boolean, discoverable),
        show_age         = coalesce(${input.showAge ?? null}::boolean, show_age),
        show_distance    = coalesce(${input.showDistance ?? null}::boolean, show_distance),
        who_can_message  = coalesce(${input.whoCanMessage ?? null}, who_can_message),
        activity_history = coalesce(${input.activityHistory ?? null}, activity_history),
        show_on_map      = coalesce(${input.showOnMap ?? null}::boolean, show_on_map)
      WHERE user_id = ${userId}`);
    return this.privacy(userId);
  }

  private async shareActivity(a: string, b: string) {
    const r = await one(
      this.db,
      sql`SELECT 1 FROM activity.participants pa JOIN activity.participants pb ON pa.activity_id = pb.activity_id
          WHERE pa.user_id = ${a} AND pb.user_id = ${b} AND pa.status = 'approved' AND pb.status = 'approved' LIMIT 1`,
    );
    return !!r;
  }
}

type PrivacyRow = {
  discoverable: boolean;
  showAge: boolean;
  showDistance: boolean;
  whoCanMessage: PrivacySettings['whoCanMessage'];
  activityHistory: PrivacySettings['activityHistory'];
  showOnMap: boolean;
};

function privacyFrom(r: PrivacyRow): PrivacySettings {
  return {
    discoverable: r.discoverable,
    showAge: r.showAge,
    showDistance: r.showDistance,
    whoCanMessage: r.whoCanMessage,
    activityHistory: r.activityHistory,
    showOnMap: r.showOnMap,
  };
}
