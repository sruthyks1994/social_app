import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import {
  DB,
  type Database,
  type Executor,
  one,
  rows,
} from '../../platform/db/database.js';
import { DEFAULT_GEO, type Geo, round6 } from '../../platform/geo.js';
import { newId } from '../../platform/ids.js';
import { normalizeKey, similarity } from '../../platform/normalize.js';
import { pgArray } from '../../platform/pg-array.js';

export type PlaceTag = {
  id: string;
  name: string;
  provider: 'osm' | 'user' | 'seed';
  providerPlaceId?: string;
  category: string;
  area?: string;
  geo?: Geo;
  reviewStatus: 'approved' | 'pending' | 'rejected';
  usageCount: number;
};

export type PlaceSearch = {
  matches: PlaceTag[];
  suggestions: PlaceTag[];
  canCreate: boolean;
  createPreview: string;
};

type PlaceRow = {
  id: string;
  name: string;
  provider: 'osm' | 'user' | 'seed';
  providerPlaceId: string | null;
  category: string;
  area: string | null;
  lat: number | null;
  lng: number | null;
  reviewStatus: 'approved' | 'pending' | 'rejected';
  usageCount: number;
  normalizedKey: string;
};

const toPlace = (r: PlaceRow): PlaceTag => ({
  id: r.id,
  name: r.name,
  provider: r.provider,
  providerPlaceId: r.providerPlaceId ?? undefined,
  category: r.category,
  area: r.area ?? undefined,
  geo:
    r.lat != null && r.lng != null
      ? { lat: round6(Number(r.lat)), lng: round6(Number(r.lng)) }
      : undefined,
  reviewStatus: r.reviewStatus,
  usageCount: Number(r.usageCount),
});

const SELECT_PLACE = sql`
  SELECT id, name, provider, provider_place_id AS "providerPlaceId", category, area,
         ST_Y(geog::geometry) AS lat, ST_X(geog::geometry) AS lng,
         review_status AS "reviewStatus", usage_count AS "usageCount",
         normalized_key AS "normalizedKey"
  FROM discovery.places`;

/** Well-known Bengaluru food spots for seed / offline nearby. */
export const BENGALURU_SEED_PLACES: {
  name: string;
  lat: number;
  lng: number;
  area: string;
  category: string;
}[] = [
  { name: 'CTR Shri Sagar', lat: 12.9985, lng: 77.5692, area: 'Malleshwaram', category: 'restaurant' },
  { name: 'Vidyarthi Bhavan', lat: 12.9452, lng: 77.5713, area: 'Basavanagudi', category: 'restaurant' },
  { name: 'MTR Lalbagh', lat: 12.9516, lng: 77.5854, area: 'Lalbagh', category: 'restaurant' },
  { name: 'Truffles Koramangala', lat: 12.9352, lng: 77.6245, area: 'Koramangala', category: 'cafe' },
  { name: 'Third Wave Coffee HSR', lat: 12.9121, lng: 77.6446, area: 'HSR Layout', category: 'cafe' },
  { name: 'Chai Point 27th Main', lat: 12.9148, lng: 77.6412, area: 'HSR Layout', category: 'cafe' },
  { name: 'Empire Restaurant Koramangala', lat: 12.9348, lng: 77.6162, area: 'Koramangala', category: 'restaurant' },
  { name: 'Meghana Foods Indiranagar', lat: 12.9784, lng: 77.6408, area: 'Indiranagar', category: 'restaurant' },
  { name: 'Toit Brewpub Indiranagar', lat: 12.9792, lng: 77.6415, area: 'Indiranagar', category: 'restaurant' },
  { name: 'Corner House Jayanagar', lat: 12.9308, lng: 77.5838, area: 'Jayanagar', category: 'cafe' },
  { name: 'Brahmin\'s Coffee Bar', lat: 12.9441, lng: 77.5751, area: 'Basavanagudi', category: 'cafe' },
  { name: 'Burma Burma Indiranagar', lat: 12.9781, lng: 77.6411, area: 'Indiranagar', category: 'restaurant' },
  { name: 'Hole in the Wall Cafe', lat: 12.9698, lng: 77.6068, area: 'Church Street', category: 'cafe' },
  { name: 'KVG Restaurant', lat: 12.9716, lng: 77.5946, area: 'Majestic', category: 'restaurant' },
  { name: 'Nagarjuna Restaurant', lat: 12.9699, lng: 77.6499, area: 'Indiranagar', category: 'restaurant' },
];

@Injectable()
export class PlacesService {
  constructor(@Inject(DB) private readonly db: Database) {}

  private async viewerPoint(userId: string): Promise<Geo> {
    const r = await one<{ lat: number; lng: number }>(
      this.db,
      sql`SELECT ST_Y(geog::geometry) AS lat, ST_X(geog::geometry) AS lng
          FROM discovery.user_locations WHERE user_id = ${userId}`,
    );
    return r
      ? { lat: Number(r.lat), lng: Number(r.lng) }
      : { ...DEFAULT_GEO };
  }

  async ensureSeedPlaces(ex: Executor = this.db) {
    for (const p of BENGALURU_SEED_PLACES) {
      await this.createOrResolve(
        {
          name: p.name,
          lat: p.lat,
          lng: p.lng,
          area: p.area,
          category: p.category,
          provider: 'seed',
          providerPlaceId: `seed:${normalizeKey(p.name)}`,
        },
        null,
        { reviewStatus: 'approved', ex },
      );
    }
  }

  async search(q: string, near?: Geo): Promise<PlaceSearch> {
    const preview = q.trim().slice(0, 80);
    const key = normalizeKey(preview);
    const list = await rows<PlaceRow>(
      this.db,
      sql`${SELECT_PLACE}
          WHERE review_status <> 'rejected'
          ORDER BY usage_count DESC, name ASC
          LIMIT 400`,
    );

    if (!key) {
      const nearby = near
        ? list
            .filter((p) => p.lat != null && p.lng != null)
            .map((p) => ({
              row: p,
              km: haversineKm(near, {
                lat: Number(p.lat),
                lng: Number(p.lng),
              }),
            }))
            .filter((x) => x.km <= 12)
            .sort((a, b) => a.km - b.km)
            .slice(0, 20)
            .map((x) => toPlace(x.row))
        : list.slice(0, 20).map(toPlace);
      return {
        matches: nearby,
        suggestions: [],
        canCreate: false,
        createPreview: '',
      };
    }

    const matches: PlaceTag[] = [];
    const suggestions: PlaceTag[] = [];
    let exact = false;
    for (const r of list) {
      const tag = toPlace(r);
      if (r.normalizedKey === key || normalizeKey(r.name) === key) {
        matches.push(tag);
        exact = true;
        continue;
      }
      if (r.name.toLowerCase().includes(key) || r.normalizedKey.includes(key)) {
        matches.push(tag);
        continue;
      }
      if (similarity(r.name, preview) > 0.35) suggestions.push(tag);
    }

    return {
      matches: matches.slice(0, 20),
      suggestions: suggestions
        .filter((s) => !matches.some((m) => m.id === s.id))
        .slice(0, 5),
      canCreate: !exact && preview.length >= 1,
      createPreview: preview,
    };
  }

  async nearby(
    viewerId: string,
    radiusKm: number,
    q?: string,
  ): Promise<PlaceTag[]> {
    const origin = await this.viewerPoint(viewerId);
    const fromDb = await rows<PlaceRow>(
      this.db,
      sql`${SELECT_PLACE}
          WHERE review_status <> 'rejected'
            AND geog IS NOT NULL
            AND ST_DWithin(geog, ST_SetSRID(ST_MakePoint(${origin.lng}, ${origin.lat}), 4326)::geography, ${radiusKm * 1000})
            AND (${q?.trim() ? normalizeKey(q) : null}::text IS NULL
                 OR normalized_key LIKE ${'%' + (q ? normalizeKey(q) : '') + '%'}
                 OR lower(name) LIKE ${'%' + (q?.trim().toLowerCase() ?? '') + '%'})
          ORDER BY geog <-> ST_SetSRID(ST_MakePoint(${origin.lng}, ${origin.lat}), 4326)::geography
          LIMIT 40`,
    );

    // Best-effort OSM enrichment; never block on network.
    const osm = await this.fetchOsmNearby(origin, radiusKm, q).catch(() => []);
    const merged = new Map<string, PlaceTag>();
    for (const r of fromDb) merged.set(r.id, toPlace(r));
    for (const p of osm) {
      const saved = await this.createOrResolve(
        {
          name: p.name,
          lat: p.lat,
          lng: p.lng,
          category: p.category,
          provider: 'osm',
          providerPlaceId: p.providerPlaceId,
          area: p.area,
        },
        null,
        { reviewStatus: 'approved' },
      );
      merged.set(saved.id, saved);
    }
    return [...merged.values()].slice(0, 40);
  }

  async createOrResolve(
    input: {
      name: string;
      lat?: number;
      lng?: number;
      area?: string;
      category?: string;
      provider?: 'osm' | 'user' | 'seed';
      providerPlaceId?: string;
    },
    userId: string | null,
    opts: {
      reviewStatus?: 'approved' | 'pending' | 'rejected';
      ex?: Executor;
    } = {},
  ): Promise<PlaceTag> {
    const ex = opts.ex ?? this.db;
    const name = input.name.trim().slice(0, 80);
    const key = normalizeKey(name);
    const provider = input.provider ?? (userId ? 'user' : 'seed');
    const reviewStatus =
      opts.reviewStatus ?? (provider === 'user' ? 'pending' : 'approved');

    if (input.providerPlaceId) {
      const byProvider = await one<PlaceRow>(
        ex,
        sql`${SELECT_PLACE}
            WHERE provider = ${provider} AND provider_place_id = ${input.providerPlaceId}`,
      );
      if (byProvider) return toPlace(byProvider);
    }

    // Exact normalized key.
    const existing = await one<PlaceRow>(
      ex,
      sql`${SELECT_PLACE} WHERE normalized_key = ${key}`,
    );
    if (existing) return toPlace(existing);

    // Geo merge: same normalized name within ~150 m.
    if (input.lat != null && input.lng != null) {
      const near = await one<PlaceRow>(
        ex,
        sql`${SELECT_PLACE}
            WHERE normalized_key = ${key}
               OR (
                 geog IS NOT NULL
                 AND ST_DWithin(geog, ST_SetSRID(ST_MakePoint(${input.lng}, ${input.lat}), 4326)::geography, 150)
                 AND normalized_key = ${key}
               )
            LIMIT 1`,
      );
      if (near) return toPlace(near);

      // Also merge if an existing place with very similar name sits nearby.
      const fuzzyNear = await rows<PlaceRow>(
        ex,
        sql`${SELECT_PLACE}
            WHERE geog IS NOT NULL
              AND ST_DWithin(geog, ST_SetSRID(ST_MakePoint(${input.lng}, ${input.lat}), 4326)::geography, 150)
            LIMIT 20`,
      );
      const hit = fuzzyNear.find((r) => similarity(r.name, name) > 0.85);
      if (hit) return toPlace(hit);
    }

    const id = newId();
    const geogSql =
      input.lat != null && input.lng != null
        ? sql`ST_SetSRID(ST_MakePoint(${input.lng}, ${input.lat}), 4326)::geography`
        : sql`NULL`;

    await ex.execute(sql`
      INSERT INTO discovery.places
        (id, name, normalized_key, provider, provider_place_id, geog, area, category, review_status, created_by)
      VALUES
        (${id}, ${name}, ${key}, ${provider}, ${input.providerPlaceId ?? null},
         ${geogSql}, ${input.area ?? null}, ${input.category ?? 'restaurant'},
         ${reviewStatus}, ${userId})
      ON CONFLICT (normalized_key) DO NOTHING`);

    const row =
      (await one<PlaceRow>(
        ex,
        sql`${SELECT_PLACE} WHERE normalized_key = ${key}`,
      )) ??
      (await one<PlaceRow>(ex, sql`${SELECT_PLACE} WHERE id = ${id}`));
    if (!row) throw new Error('Failed to create place');
    return toPlace(row);
  }

  async forUsers(
    userIds: string[],
    ex: Executor = this.db,
  ): Promise<Map<string, PlaceTag[]>> {
    const map = new Map<string, PlaceTag[]>();
    if (!userIds.length) return map;
    const list = await rows<PlaceRow & { userId: string }>(
      ex,
      sql`SELECT up.user_id AS "userId", p.id, p.name, p.provider, p.provider_place_id AS "providerPlaceId",
                 p.category, p.area, ST_Y(p.geog::geometry) AS lat, ST_X(p.geog::geometry) AS lng,
                 p.review_status AS "reviewStatus", p.usage_count AS "usageCount",
                 p.normalized_key AS "normalizedKey"
          FROM discovery.user_places up
          JOIN discovery.places p ON p.id = up.place_id
          WHERE up.user_id = ANY(${pgArray(userIds)}::uuid[])
            AND p.review_status <> 'rejected'`,
    );
    for (const r of list) {
      const arr = map.get(r.userId) ?? [];
      arr.push(toPlace(r));
      map.set(r.userId, arr);
    }
    return map;
  }

  async setUserPlaces(
    userId: string,
    placeIds: string[],
    interestId: string | null = null,
    ex: Executor = this.db,
  ) {
    const unique = [...new Set(placeIds)].slice(0, 20);
    await ex.execute(
      sql`DELETE FROM discovery.user_places WHERE user_id = ${userId}`,
    );
    for (const placeId of unique) {
      const place = await one<{ id: string; reviewStatus: string }>(
        ex,
        sql`SELECT id, review_status AS "reviewStatus" FROM discovery.places WHERE id = ${placeId}`,
      );
      if (!place || place.reviewStatus === 'rejected') continue;
      await ex.execute(sql`
        INSERT INTO discovery.user_places (user_id, place_id, interest_id)
        VALUES (${userId}, ${placeId}, ${interestId})
        ON CONFLICT DO NOTHING`);
      await ex.execute(
        sql`UPDATE discovery.places SET usage_count = usage_count + 1, updated_at = now() WHERE id = ${placeId}`,
      );
    }
  }

  private async fetchOsmNearby(
    origin: Geo,
    radiusKm: number,
    q?: string,
  ): Promise<
    {
      name: string;
      lat: number;
      lng: number;
      category: string;
      providerPlaceId: string;
      area?: string;
    }[]
  > {
    const radiusM = Math.min(Math.round(radiusKm * 1000), 8000);
    const filter = q?.trim()
      ? `["name"~"${escapeOverpass(q.trim())}",i]`
      : '';
    const query = `
      [out:json][timeout:8];
      (
        node["amenity"~"restaurant|cafe|fast_food"]${filter}(around:${radiusM},${origin.lat},${origin.lng});
        way["amenity"~"restaurant|cafe|fast_food"]${filter}(around:${radiusM},${origin.lat},${origin.lng});
      );
      out center 25;`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        elements?: {
          id: number;
          type: string;
          lat?: number;
          lon?: number;
          center?: { lat: number; lon: number };
          tags?: { name?: string; amenity?: string };
        }[];
      };
      return (data.elements ?? [])
        .map((el) => {
          const lat = el.lat ?? el.center?.lat;
          const lng = el.lon ?? el.center?.lon;
          const name = el.tags?.name?.trim();
          if (lat == null || lng == null || !name) return null;
          return {
            name,
            lat,
            lng,
            category: el.tags?.amenity ?? 'restaurant',
            providerPlaceId: `osm:${el.type}/${el.id}`,
          };
        })
        .filter((x): x is NonNullable<typeof x> => !!x)
        .slice(0, 25);
    } finally {
      clearTimeout(timer);
    }
  }
}

function haversineKm(a: Geo, b: Geo) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function escapeOverpass(s: string) {
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}
