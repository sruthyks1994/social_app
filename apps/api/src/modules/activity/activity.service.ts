import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type SQL, sql } from 'drizzle-orm';

import {
  DB,
  type Database,
  type Executor,
  one,
  rows,
} from '../../platform/db/database.js';
import { type Geo, round6 } from '../../platform/geo.js';
import { newId } from '../../platform/ids.js';
import { enqueue } from '../../platform/outbox/outbox.js';
import { LocationService } from '../location/location.module.js';
import { MessagingService } from '../messaging/messaging.service.js';
import {
  pgArray,
  ProfileService,
  type UserSummary,
} from '../profile/profile.service.js';
import { SafetyService } from '../safety/safety.module.js';

export const CATEGORIES = [
  'coffee',
  'sports',
  'outdoors',
  'food',
  'music',
  'games',
  'art',
  'wellness',
  'tech',
  'learning',
  'kpop',
  'bl',
  'date',
] as const;

export type FeedFilters = {
  radiusKm: number;
  category?: (typeof CATEGORIES)[number];
  q?: string;
  when?: 'any' | 'today' | 'weekend' | 'week';
  format?: 'group' | 'one_on_one';
  verifiedHosts?: boolean;
  openOnly?: boolean;
};

export type CreateActivityInput = {
  title: string;
  description: string;
  categoryId: (typeof CATEGORIES)[number];
  format: 'group' | 'one_on_one';
  startsAt: string;
  durationMins: number;
  area: string;
  venue: string;
  capacity: number;
  joinPolicy: 'open' | 'approval';
  visibility: 'public' | 'verified_only';
  emoji?: string;
};

type MyStatus = 'none' | 'requested' | 'approved' | 'host';

type Row = {
  id: string;
  title: string;
  description: string;
  categoryId: string;
  format: 'group' | 'one_on_one';
  hostId: string;
  startsAt: string | Date;
  durationMins: number;
  area: string;
  venue: string;
  capacity: number;
  participantCount: number;
  joinPolicy: 'open' | 'approval';
  visibility: 'public' | 'verified_only';
  status: 'published' | 'cancelled';
  emoji: string | null;
  conversationId: string | null;
  lat: number;
  lng: number;
  distanceKm: number;
  participantIds: string[];
  myStatus: MyStatus;
};

const point = (g: Geo) =>
  sql`ST_SetSRID(ST_MakePoint(${g.lng}, ${g.lat}), 4326)::geography`;

function selectActivities(viewerId: string, origin: Geo) {
  return sql`
    SELECT a.id, a.title, a.description, a.category AS "categoryId", a.format, a.host_id AS "hostId", a.starts_at AS "startsAt",
           a.duration_mins AS "durationMins", a.area, a.venue, a.capacity, a.participant_count AS "participantCount",
           a.join_policy AS "joinPolicy", a.visibility, a.status, a.emoji, a.conversation_id AS "conversationId",
           ST_Y(a.location_approx::geometry) AS lat, ST_X(a.location_approx::geometry) AS lng,
           ST_Distance(a.location_approx, ${point(origin)}) / 1000.0 AS "distanceKm",
           coalesce((SELECT array_agg(p.user_id::text ORDER BY (p.role = 'host') DESC, p.requested_at)
                     FROM activity.participants p WHERE p.activity_id = a.id AND p.status = 'approved'), '{}') AS "participantIds",
           coalesce((SELECT CASE WHEN p.role = 'host' THEN 'host' WHEN p.status IN ('approved', 'requested') THEN p.status ELSE 'none' END
                     FROM activity.participants p WHERE p.activity_id = a.id AND p.user_id = ${viewerId}), 'none') AS "myStatus"
    FROM activity.activities a`;
}

@Injectable()
export class ActivityService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ProfileService) private readonly profiles: ProfileService,
    @Inject(SafetyService) private readonly safety: SafetyService,
    @Inject(LocationService) private readonly location: LocationService,
    @Inject(MessagingService) private readonly messaging: MessagingService,
  ) {}

  /** Shapes rows for a viewer: exact venue and chat only for members; blocked people left out. */
  async toDtos(list: Row[], viewerId: string, ex: Executor = this.db) {
    const ids = list.flatMap((a) => [
      a.hostId,
      ...a.participantIds.map(String),
    ]);
    const people = await this.profiles.summaries(
      [...new Set(ids)],
      viewerId,
      ex,
    );
    const byId = new Map<string, UserSummary>(people.map((p) => [p.id, p]));
    return list.map((a) => {
      const member = a.myStatus === 'host' || a.myStatus === 'approved';
      return {
        id: a.id,
        title: a.title,
        description: a.description,
        categoryId: a.categoryId,
        format: a.format,
        hostId: a.hostId,
        host: byId.get(a.hostId) ?? null,
        startsAt: new Date(a.startsAt).toISOString(),
        durationMins: a.durationMins,
        area: a.area,
        venue: member ? a.venue : undefined,
        distanceKm: Math.round(Number(a.distanceKm) * 10) / 10,
        capacity: a.capacity,
        participantCount: a.participantCount,
        participants: a.participantIds
          .map(String)
          .flatMap((id) => byId.get(id) ?? []),
        joinPolicy: a.joinPolicy,
        visibility: a.visibility,
        myStatus: a.myStatus,
        conversationId: member ? (a.conversationId ?? undefined) : undefined,
        cancelled: a.status === 'cancelled',
        emoji: a.emoji ?? undefined,
        geo: { lat: round6(Number(a.lat)), lng: round6(Number(a.lng)) },
      };
    });
  }

  async feed(viewerId: string, f: FeedFilters) {
    const origin = await this.location.viewerPoint(viewerId);
    const hidden = await this.safety.hiddenFrom(viewerId);
    const badges = await this.profiles.badges(viewerId);
    const verifiedViewer = badges.photo || badges.id;
    const none = sql.raw('');
    const conds: SQL[] = [
      f.category ? sql` AND a.category = ${f.category}` : none,
      f.q
        ? sql` AND (a.title ILIKE ${`%${escapeLike(f.q)}%`} OR a.area ILIKE ${`%${escapeLike(f.q)}%`})`
        : none,
      f.format ? sql` AND a.format = ${f.format}` : none,
      f.openOnly ? sql` AND a.join_policy = 'open'` : none,
      f.when === 'today'
        ? sql` AND (a.starts_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date`
        : none,
      f.when === 'week'
        ? sql` AND a.starts_at < now() + interval '7 days'`
        : none,
      f.when === 'weekend'
        ? sql` AND extract(isodow FROM a.starts_at AT TIME ZONE 'Asia/Kolkata') IN (6, 7) AND a.starts_at < now() + interval '8 days'`
        : none,
      f.verifiedHosts
        ? sql` AND EXISTS (SELECT 1 FROM verification.badges b WHERE b.user_id = a.host_id AND (b.photo OR b.id))`
        : none,
    ];
    const list = await rows<Row>(
      this.db,
      sql`SELECT * FROM (${selectActivities(viewerId, origin)}
            WHERE a.status = 'published' AND a.starts_at > now()
              AND ST_DWithin(a.location_approx, ${point(origin)}, ${f.radiusKm * 1000})
              AND NOT (a.host_id = ANY(${pgArray(hidden)}::uuid[]))
              ${sql.join(conds, sql.raw(''))}
          ) x
          WHERE ${verifiedViewer}::boolean OR x.visibility = 'public' OR x."myStatus" <> 'none'
          ORDER BY x."startsAt" LIMIT 100`,
    );
    return this.toDtos(list, viewerId);
  }

  async get(viewerId: string, id: string) {
    const origin = await this.location.viewerPoint(viewerId);
    const r = await one<Row>(
      this.db,
      sql`${selectActivities(viewerId, origin)} WHERE a.id = ${id}`,
    );
    if (
      !r ||
      (r.hostId !== viewerId &&
        (await this.safety.isBlockedEitherWay(viewerId, r.hostId)))
    )
      throw new NotFoundException('Plan not found');
    return (await this.toDtos([r], viewerId))[0]!;
  }

  async mine(viewerId: string, status: 'going' | 'hosting' | 'requested') {
    const origin = await this.location.viewerPoint(viewerId);
    const cond =
      status === 'hosting'
        ? sql`p.role = 'host'`
        : status === 'going'
          ? sql`p.role = 'participant' AND p.status = 'approved'`
          : sql`p.status = 'requested'`;
    const list = await rows<Row>(
      this.db,
      sql`${selectActivities(viewerId, origin)}
          WHERE a.starts_at > now() - interval '30 days'
            AND EXISTS (SELECT 1 FROM activity.participants p WHERE p.activity_id = a.id AND p.user_id = ${viewerId} AND ${cond})
          ORDER BY a.starts_at`,
    );
    return this.toDtos(list, viewerId);
  }

  async create(hostId: string, input: CreateActivityInput) {
    const startsAt = new Date(input.startsAt);
    const now = Date.now();
    if (startsAt.getTime() < now + 15 * 60_000)
      throw new BadRequestException(
        'Pick a time at least 15 minutes from now.',
      );
    if (startsAt.getTime() > now + 90 * 86_400_000)
      throw new BadRequestException('Plans can be up to 90 days ahead.');
    const centre = await this.location.areaCentre(input.area);
    if (!centre) throw new BadRequestException('Unknown area.');
    const capacity = input.format === 'one_on_one' ? 2 : input.capacity;

    const id = newId();
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`
        INSERT INTO activity.activities (id, host_id, title, description, category, format, starts_at, duration_mins, area, venue,
                                         location_approx, capacity, join_policy, visibility, emoji)
        VALUES (${id}, ${hostId}, ${input.title}, ${input.description}, ${input.categoryId}, ${input.format}, ${startsAt.toISOString()},
                ${input.durationMins}, ${input.area}, ${input.venue}, ${point(centre)}, ${capacity}, ${input.joinPolicy},
                ${input.visibility}, ${input.emoji ?? null})`);
      await tx.execute(
        sql`INSERT INTO activity.participants (activity_id, user_id, role, status, decided_at) VALUES (${id}, ${hostId}, 'host', 'approved', now())`,
      );
      const conversationId = await this.messaging.createActivityConversation(
        tx,
        id,
        input.title,
        hostId,
      );
      await tx.execute(
        sql`UPDATE activity.activities SET conversation_id = ${conversationId} WHERE id = ${id}`,
      );
    });
    return this.get(hostId, id);
  }

  /** Row-locks the plan, so joins/approvals can't overbook even under concurrency. */
  private async lock(tx: Executor, id: string) {
    const a = await one<{
      hostId: string;
      status: string;
      started: boolean;
      joinPolicy: 'open' | 'approval';
      visibility: string;
      conversationId: string;
      title: string;
    }>(
      tx,
      sql`SELECT host_id AS "hostId", status, starts_at <= now() AS started, join_policy AS "joinPolicy", visibility,
                 conversation_id AS "conversationId", title
          FROM activity.activities WHERE id = ${id} FOR UPDATE`,
    );
    if (!a) throw new NotFoundException('Plan not found');
    return a;
  }

  private async takeSeat(tx: Executor, id: string) {
    const ok = await one(
      tx,
      sql`UPDATE activity.activities SET participant_count = participant_count + 1 WHERE id = ${id} AND participant_count < capacity RETURNING id`,
    );
    if (!ok) throw new ConflictException('This plan is full.');
  }

  async join(viewerId: string, id: string) {
    await this.db.transaction(async (tx) => {
      const a = await this.lock(tx, id);
      if (a.status !== 'published' || a.started)
        throw new ConflictException('This plan is no longer open.');
      if (a.hostId === viewerId)
        throw new ConflictException("You're hosting this plan.");
      if (await this.safety.isBlockedEitherWay(viewerId, a.hostId, tx))
        throw new NotFoundException('Plan not found');
      if (a.visibility === 'verified_only') {
        const b = await this.profiles.badges(viewerId, tx);
        if (!b.photo && !b.id)
          throw new ForbiddenException(
            'This plan is for verified people only.',
          );
      }
      const existing = await one<{ status: string }>(
        tx,
        sql`SELECT status FROM activity.participants WHERE activity_id = ${id} AND user_id = ${viewerId}`,
      );
      if (existing?.status === 'approved' || existing?.status === 'requested')
        return;
      if (existing?.status === 'declined' || existing?.status === 'removed')
        throw new ForbiddenException(
          "The host isn't taking your request for this plan.",
        );

      if (a.joinPolicy === 'open') {
        await this.takeSeat(tx, id);
        await this.upsertParticipant(tx, id, viewerId, 'approved');
        await this.messaging.addMember(tx, a.conversationId, viewerId);
        await enqueue(tx, 'activity.joined', {
          activityId: id,
          userId: viewerId,
          hostId: a.hostId,
          title: a.title,
        });
      } else {
        await this.upsertParticipant(tx, id, viewerId, 'requested');
        await enqueue(tx, 'activity.join_requested', {
          activityId: id,
          userId: viewerId,
          hostId: a.hostId,
          title: a.title,
        });
      }
    });
    return this.get(viewerId, id);
  }

  async leave(viewerId: string, id: string) {
    await this.db.transaction(async (tx) => {
      const a = await this.lock(tx, id);
      if (a.hostId === viewerId)
        throw new ConflictException(
          'Hosts cancel the plan instead of leaving it.',
        );
      const p = await one<{ status: string }>(
        tx,
        sql`SELECT status FROM activity.participants WHERE activity_id = ${id} AND user_id = ${viewerId}`,
      );
      if (p?.status === 'approved') {
        await tx.execute(
          sql`UPDATE activity.participants SET status = 'left', decided_at = now() WHERE activity_id = ${id} AND user_id = ${viewerId}`,
        );
        await tx.execute(
          sql`UPDATE activity.activities SET participant_count = participant_count - 1 WHERE id = ${id}`,
        );
        await this.messaging.removeMember(tx, a.conversationId, viewerId);
      } else if (p?.status === 'requested') {
        await tx.execute(
          sql`DELETE FROM activity.participants WHERE activity_id = ${id} AND user_id = ${viewerId}`,
        );
      }
    });
    return this.get(viewerId, id);
  }

  async cancel(viewerId: string, id: string) {
    await this.db.transaction(async (tx) => {
      const a = await this.lock(tx, id);
      if (a.hostId !== viewerId)
        throw new ForbiddenException('Only the host can cancel this plan.');
      if (a.status === 'cancelled') return;
      await tx.execute(
        sql`UPDATE activity.activities SET status = 'cancelled' WHERE id = ${id}`,
      );
      const ps = await rows<{ userId: string }>(
        tx,
        sql`SELECT user_id AS "userId" FROM activity.participants WHERE activity_id = ${id} AND role = 'participant' AND status IN ('approved', 'requested')`,
      );
      await enqueue(tx, 'activity.cancelled', {
        activityId: id,
        title: a.title,
        participantIds: ps.map((p) => p.userId),
      });
    });
    return this.get(viewerId, id);
  }

  async requests(hostId: string, id: string) {
    const a = await one<{ hostId: string }>(
      this.db,
      sql`SELECT host_id AS "hostId" FROM activity.activities WHERE id = ${id}`,
    );
    if (!a) throw new NotFoundException('Plan not found');
    if (a.hostId !== hostId)
      throw new ForbiddenException('Only the host can see requests.');
    const ps = await rows<{ userId: string; requestedAt: string | Date }>(
      this.db,
      sql`SELECT user_id AS "userId", requested_at AS "requestedAt" FROM activity.participants
          WHERE activity_id = ${id} AND status = 'requested' ORDER BY requested_at`,
    );
    const users = await this.profiles.publicUsers(
      ps.map((p) => p.userId),
      hostId,
    );
    return ps.flatMap((p) => {
      const user = users.get(p.userId);
      return user
        ? [{ user, requestedAt: new Date(p.requestedAt).toISOString() }]
        : [];
    });
  }

  async decide(
    hostId: string,
    id: string,
    userId: string,
    decision: 'approve' | 'decline',
  ) {
    await this.db.transaction(async (tx) => {
      const a = await this.lock(tx, id);
      if (a.hostId !== hostId)
        throw new ForbiddenException('Only the host can decide requests.');
      const p = await one<{ status: string }>(
        tx,
        sql`SELECT status FROM activity.participants WHERE activity_id = ${id} AND user_id = ${userId} FOR UPDATE`,
      );
      if (p?.status !== 'requested')
        throw new NotFoundException('No pending request from this person.');
      if (decision === 'approve') {
        await this.takeSeat(tx, id);
        await tx.execute(
          sql`UPDATE activity.participants SET status = 'approved', decided_at = now() WHERE activity_id = ${id} AND user_id = ${userId}`,
        );
        await this.messaging.addMember(tx, a.conversationId, userId);
        const host = await this.profiles.summaries([hostId], hostId, tx);
        await enqueue(tx, 'activity.request_approved', {
          activityId: id,
          userId,
          title: a.title,
          hostName: host[0]?.name ?? 'The host',
        });
      } else {
        await tx.execute(
          sql`UPDATE activity.participants SET status = 'declined', decided_at = now() WHERE activity_id = ${id} AND user_id = ${userId}`,
        );
        await enqueue(tx, 'activity.request_declined', {
          activityId: id,
          userId,
          title: a.title,
        });
      }
    });
    return this.get(hostId, id);
  }

  private async upsertParticipant(
    tx: Executor,
    activityId: string,
    userId: string,
    status: 'approved' | 'requested',
  ) {
    await tx.execute(sql`
      INSERT INTO activity.participants (activity_id, user_id, role, status, decided_at)
      VALUES (${activityId}, ${userId}, 'participant', ${status}, ${status === 'approved' ? sql`now()` : null})
      ON CONFLICT (activity_id, user_id) DO UPDATE SET status = excluded.status, requested_at = now(), decided_at = excluded.decided_at`);
  }

  /** Area-level plan pins for the map (same visibility rules as the feed). */
  forMap(viewerId: string, radiusKm: number) {
    return this.feed(viewerId, { radiusKm });
  }

  /**
   * Member check-in: open from 30 min before start until 2 h after.
   * Marks attendance present and feeds reliability.
   */
  async checkIn(viewerId: string, id: string) {
    await this.db.transaction(async (tx) => {
      const a = await one<{
        hostId: string;
        status: string;
        title: string;
        startsAt: string | Date;
        durationMins: number;
      }>(
        tx,
        sql`SELECT host_id AS "hostId", status, title, starts_at AS "startsAt", duration_mins AS "durationMins"
            FROM activity.activities WHERE id = ${id} FOR UPDATE`,
      );
      if (!a || a.status !== 'published')
        throw new NotFoundException('Plan not found');
      const start = new Date(a.startsAt).getTime();
      const end = start + a.durationMins * 60_000;
      const now = Date.now();
      if (now < start - 30 * 60_000 || now > end + 2 * 60 * 60_000)
        throw new BadRequestException(
          'Check-in is open from 30 minutes before the plan until 2 hours after it ends.',
        );
      const p = await one<{ status: string; checkedInAt: string | null }>(
        tx,
        sql`SELECT status, checked_in_at AS "checkedInAt" FROM activity.participants
            WHERE activity_id = ${id} AND user_id = ${viewerId} FOR UPDATE`,
      );
      if (!p || p.status !== 'approved')
        throw new ForbiddenException('Only people on this plan can check in.');
      if (p.checkedInAt) return;
      await tx.execute(
        sql`UPDATE activity.participants
            SET checked_in_at = now(), attendance = coalesce(attendance, 'present')
            WHERE activity_id = ${id} AND user_id = ${viewerId}`,
      );
      await enqueue(tx, 'activity.checked_in', {
        activityId: id,
        userId: viewerId,
        hostId: a.hostId,
        title: a.title,
      });
    });
    return this.get(viewerId, id);
  }

  /** Host marks a guest present / no-show after the plan window. */
  async markAttendance(
    hostId: string,
    id: string,
    userId: string,
    attendance: 'present' | 'no_show',
  ) {
    await this.db.transaction(async (tx) => {
      const a = await one<{
        hostId: string;
        startsAt: string | Date;
        durationMins: number;
      }>(
        tx,
        sql`SELECT host_id AS "hostId", starts_at AS "startsAt", duration_mins AS "durationMins"
            FROM activity.activities WHERE id = ${id} FOR UPDATE`,
      );
      if (!a) throw new NotFoundException('Plan not found');
      if (a.hostId !== hostId)
        throw new ForbiddenException('Only the host can mark attendance.');
      const end =
        new Date(a.startsAt).getTime() + a.durationMins * 60_000;
      if (Date.now() < end - 15 * 60_000)
        throw new BadRequestException(
          'Attendance can be marked near the end of the plan or after.',
        );
      const p = await one<{ status: string; role: string }>(
        tx,
        sql`SELECT status, role FROM activity.participants
            WHERE activity_id = ${id} AND user_id = ${userId} FOR UPDATE`,
      );
      if (!p || p.status !== 'approved' || p.role !== 'participant')
        throw new NotFoundException('No guest to mark on this plan.');
      await tx.execute(
        sql`UPDATE activity.participants SET attendance = ${attendance},
            checked_in_at = CASE WHEN ${attendance} = 'present' THEN coalesce(checked_in_at, now()) ELSE checked_in_at END
            WHERE activity_id = ${id} AND user_id = ${userId}`,
      );
    });
    return this.get(hostId, id);
  }

  /**
   * Instant hangout from a live vibe: open plan starting ~45 minutes from now
   * in the user's current area (1-tap "who's free for chai?").
   */
  async createInstant(
    hostId: string,
    input: {
      title?: string;
      categoryId?: (typeof CATEGORIES)[number];
      venue?: string;
      capacity?: number;
      emoji?: string;
    },
  ) {
    const origin = await this.location.viewerPoint(hostId);
    const vibe = await this.location.myVibe(hostId);
    if (!vibe)
      throw new BadRequestException(
        'Set a vibe on the map first, then turn it into a hangout.',
      );
    const area = origin.area ?? 'HSR Layout';
    const startsAt = new Date(Date.now() + 45 * 60_000).toISOString();
    const categoryId = input.categoryId ?? guessCategory(vibe.text, vibe.emoji);
    return this.create(hostId, {
      title: input.title?.trim() || `${vibe.emoji} ${vibe.text}`.slice(0, 60),
      description: `Instant hangout from a live vibe. Be ready in ~45 minutes.`,
      categoryId,
      format: 'group',
      startsAt,
      durationMins: 90,
      area,
      venue: input.venue?.trim() || `Meet in ${area} (exact spot in chat)`,
      capacity: input.capacity ?? 6,
      joinPolicy: 'open',
      visibility: 'public',
      emoji: input.emoji ?? vibe.emoji,
    });
  }
}

function guessCategory(
  text: string,
  emoji: string,
): (typeof CATEGORIES)[number] {
  const t = `${emoji} ${text}`.toLowerCase();
  if (/date|dating|💘|🌹|💑/.test(t)) return 'date';
  if (/chai|coffee|café|cafe|🍵|☕/.test(t)) return 'coffee';
  if (/trek|hike|outdoors|⛰️|🥾/.test(t)) return 'outdoors';
  if (/badminton|football|run|sports|🏸|⚽/.test(t)) return 'sports';
  if (/board|game|chess|🎲/.test(t)) return 'games';
  if (/food|brunch|dinner|🍜|🍕/.test(t)) return 'food';
  if (/music|jam|🎸|🎵/.test(t)) return 'music';
  return 'coffee';
}

function escapeLike(s: string) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}
