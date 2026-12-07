import {
  Controller,
  Get,
  Inject,
  Injectable,
  Module,
  Query,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';

import { ENV, type Env } from '../../config/env.js';
import { DB, type Database, rows } from '../../platform/db/database.js';
import { distanceBucket, type Geo, round6 } from '../../platform/geo.js';
import { Zod } from '../../platform/http/zod.js';
import {
  type AuthUser,
  CurrentUser,
} from '../../platform/security/auth.guard.js';
import { ActivityModule } from '../activity/activity.module.js';
import { ActivityService } from '../activity/activity.service.js';
import {
  LocationModule,
  LocationService,
} from '../location/location.module.js';
import { pgArray, ProfileService } from '../profile/profile.service.js';
import { ProfileModule } from '../profile/profile.module.js';
import { SafetyModule, SafetyService } from '../safety/safety.module.js';

/**
 * The map: plans at area level plus people who opted in, at their snapped (~500 m) position.
 * Only people who are discoverable, opted in, active in the last week and not blocked appear.
 * Distances to people are bucketed, never exact.
 */
@Injectable()
class DiscoveryService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(LocationService) private readonly location: LocationService,
    @Inject(ProfileService) private readonly profiles: ProfileService,
    @Inject(SafetyService) private readonly safety: SafetyService,
    @Inject(ActivityService) private readonly activities: ActivityService,
  ) {}

  async map(viewerId: string, radiusKm: number) {
    const origin = await this.location.viewerPoint(viewerId);
    const hidden = await this.safety.hiddenFrom(viewerId);
    const privacy = await this.profiles.privacy(viewerId);
    const nearby = await rows<{
      userId: string;
      lat: number;
      lng: number;
      area: string | null;
      km: number;
      vibeEmoji: string | null;
      vibeText: string | null;
      vibeExpiresAt: string | Date | null;
    }>(
      this.db,
      sql`SELECT l.user_id AS "userId", ST_Y(l.geog::geometry) AS lat, ST_X(l.geog::geometry) AS lng, l.area,
                 ST_Distance(l.geog, ST_SetSRID(ST_MakePoint(${origin.lng}, ${origin.lat}), 4326)::geography) / 1000.0 AS km,
                 v.emoji AS "vibeEmoji", v.text AS "vibeText", v.expires_at AS "vibeExpiresAt"
          FROM discovery.user_locations l
          JOIN profile.privacy_settings s ON s.user_id = l.user_id AND s.show_on_map AND s.discoverable
          JOIN profile.profiles p ON p.user_id = l.user_id AND p.onboarded_at IS NOT NULL AND p.last_seen_at > now() - interval '7 days'
          JOIN identity.users u ON u.id = l.user_id AND u.status = 'active'
          LEFT JOIN discovery.vibes v ON v.user_id = l.user_id AND v.expires_at > now()
          WHERE l.user_id <> ${viewerId}
            AND NOT (l.user_id = ANY(${pgArray(hidden)}::uuid[]))
            AND ST_DWithin(l.geog, ST_SetSRID(ST_MakePoint(${origin.lng}, ${origin.lat}), 4326)::geography, ${radiusKm * 1000})
          ORDER BY km LIMIT 200`,
    );
    const users = await this.profiles.publicUsers(
      nearby.map((n) => n.userId),
      viewerId,
    );
    const people = nearby.flatMap((n) => {
      const user = users.get(n.userId);
      if (!user) return [];
      return [
        {
          user,
          geo: {
            lat: round6(Number(n.lat)),
            lng: round6(Number(n.lng)),
          } satisfies Geo,
          precisionM: 500,
          area: n.area,
          distance: distanceBucket(Number(n.km)),
          vibe:
            n.vibeEmoji && n.vibeText && n.vibeExpiresAt
              ? {
                  emoji: n.vibeEmoji,
                  text: n.vibeText,
                  expiresAt: new Date(n.vibeExpiresAt).toISOString(),
                }
              : undefined,
        },
      ];
    });
    const plans = await this.activities.forMap(viewerId, radiusKm);
    return {
      me: {
        geo: { lat: origin.lat, lng: origin.lng },
        area: origin.area,
        visible: privacy.showOnMap,
        vibe: await this.location.myVibe(viewerId),
      },
      people,
      plans,
      // India-first map hint for clients (osm / mappls / google).
      mapProvider: this.env.MAP_PROVIDER,
    };
  }
}

const mapSchema = z.object({
  radiusKm: z.coerce.number().min(1).max(25).default(12),
});

@Controller('map')
class DiscoveryController {
  constructor(
    @Inject(DiscoveryService) private readonly discovery: DiscoveryService,
  ) {}

  @Get()
  map(
    @CurrentUser() user: AuthUser,
    @Query(new Zod(mapSchema)) q: z.infer<typeof mapSchema>,
  ) {
    return this.discovery.map(user.id, q.radiusKm);
  }
}

@Module({
  imports: [ActivityModule, LocationModule, ProfileModule, SafetyModule],
  controllers: [DiscoveryController],
  providers: [DiscoveryService],
})
export class DiscoveryModule {}
