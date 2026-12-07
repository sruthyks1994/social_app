import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Inject,
  Injectable,
  Module,
  type OnModuleInit,
  Put,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';

import {
  DB,
  type Database,
  type Executor,
  one,
} from '../../platform/db/database.js';
import { DEFAULT_GEO, type Geo, snapToGrid } from '../../platform/geo.js';
import { RateLimiter } from '../../platform/http/rate-limit.js';
import { Zod } from '../../platform/http/zod.js';
import { OutboxBus } from '../../platform/outbox/outbox.js';
import {
  type AuthUser,
  CurrentUser,
} from '../../platform/security/auth.guard.js';

export type Vibe = { emoji: string; text: string; expiresAt: string };

/** Owns the discovery schema: snapped user positions, area names and vibes. */
@Injectable()
export class LocationService implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(OutboxBus) private readonly bus: OutboxBus,
  ) {}

  onModuleInit() {
    this.bus.on('account.deleted', async ({ userId }, { tx }) => {
      await tx.execute(
        sql`DELETE FROM discovery.user_locations WHERE user_id = ${userId}`,
      );
      await tx.execute(
        sql`DELETE FROM discovery.vibes WHERE user_id = ${userId}`,
      );
    });
  }

  /** The viewer's snapped position (or the city default) — used as the origin for distances. */
  async viewerPoint(
    userId: string,
    ex: Executor = this.db,
  ): Promise<Geo & { area: string | null }> {
    const r = await one<{ lat: number; lng: number; area: string | null }>(
      ex,
      sql`SELECT ST_Y(geog::geometry) AS lat, ST_X(geog::geometry) AS lng, area FROM discovery.user_locations WHERE user_id = ${userId}`,
    );
    return r
      ? { lat: Number(r.lat), lng: Number(r.lng), area: r.area }
      : { ...DEFAULT_GEO, area: 'HSR Layout' };
  }

  /** Raw coordinates are snapped to the ~500 m grid before they touch the database. */
  async setLocation(userId: string, raw: Geo) {
    const p = snapToGrid(raw);
    const area = await this.nearestArea(p);
    await this.db.execute(sql`
      INSERT INTO discovery.user_locations (user_id, geog, area, updated_at)
      VALUES (${userId}, ST_SetSRID(ST_MakePoint(${p.lng}, ${p.lat}), 4326)::geography, ${area}, now())
      ON CONFLICT (user_id) DO UPDATE SET geog = excluded.geog, area = excluded.area, updated_at = now()`);
    return { lat: p.lat, lng: p.lng, area, precisionM: 500 };
  }

  async nearestArea(p: Geo, ex: Executor = this.db): Promise<string | null> {
    const r = await one<{ name: string }>(
      ex,
      sql`SELECT name FROM discovery.areas
          WHERE ST_DWithin(geog, ST_SetSRID(ST_MakePoint(${p.lng}, ${p.lat}), 4326)::geography, 3000)
          ORDER BY geog <-> ST_SetSRID(ST_MakePoint(${p.lng}, ${p.lat}), 4326)::geography LIMIT 1`,
    );
    return r?.name ?? null;
  }

  async areaCentre(name: string, ex: Executor = this.db): Promise<Geo | null> {
    const r = await one<{ lat: number; lng: number }>(
      ex,
      sql`SELECT ST_Y(geog::geometry) AS lat, ST_X(geog::geometry) AS lng FROM discovery.areas WHERE name = ${name}`,
    );
    return r ? { lat: Number(r.lat), lng: Number(r.lng) } : null;
  }

  async setVibe(
    userId: string,
    v: { emoji: string; text: string; hours: number },
  ): Promise<Vibe> {
    const r = await one<{ expiresAt: string | Date }>(
      this.db,
      sql`INSERT INTO discovery.vibes (user_id, emoji, text, expires_at)
          VALUES (${userId}, ${v.emoji}, ${v.text}, now() + make_interval(hours => ${v.hours}))
          ON CONFLICT (user_id) DO UPDATE SET emoji = excluded.emoji, text = excluded.text, expires_at = excluded.expires_at
          RETURNING expires_at AS "expiresAt"`,
    );
    return {
      emoji: v.emoji,
      text: v.text,
      expiresAt: new Date(r!.expiresAt).toISOString(),
    };
  }

  async clearVibe(userId: string) {
    await this.db.execute(
      sql`DELETE FROM discovery.vibes WHERE user_id = ${userId}`,
    );
  }

  async myVibe(userId: string): Promise<Vibe | undefined> {
    const r = await one<{
      emoji: string;
      text: string;
      expiresAt: string | Date;
    }>(
      this.db,
      sql`SELECT emoji, text, expires_at AS "expiresAt" FROM discovery.vibes WHERE user_id = ${userId} AND expires_at > now()`,
    );
    return r
      ? {
          emoji: r.emoji,
          text: r.text,
          expiresAt: new Date(r.expiresAt).toISOString(),
        }
      : undefined;
  }
}

const locationSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  })
  .strict();
const vibeSchema = z
  .object({
    emoji: z.string().min(1).max(8),
    text: z.string().trim().min(2).max(40),
    hours: z.number().int().min(1).max(3),
  })
  .strict();

@Controller('me')
class LocationController {
  private readonly locationLimit = new RateLimiter(30, 60 * 60_000);

  constructor(
    @Inject(LocationService) private readonly location: LocationService,
  ) {}

  /** Returns the snapped position actually stored, so the client can show "~500 m" honestly. */
  @Put('location')
  setLocation(
    @CurrentUser() user: AuthUser,
    @Body(new Zod(locationSchema)) body: z.infer<typeof locationSchema>,
  ) {
    this.locationLimit.consume(user.id);
    return this.location.setLocation(user.id, body);
  }

  @Put('vibe')
  setVibe(
    @CurrentUser() user: AuthUser,
    @Body(new Zod(vibeSchema)) body: z.infer<typeof vibeSchema>,
  ) {
    return this.location.setVibe(user.id, body);
  }

  @Delete('vibe')
  @HttpCode(204)
  async clearVibe(@CurrentUser() user: AuthUser) {
    await this.location.clearVibe(user.id);
  }
}

@Module({
  controllers: [LocationController],
  providers: [LocationService],
  exports: [LocationService],
})
export class LocationModule {}
