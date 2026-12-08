import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Module,
  type OnModuleInit,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';

import {
  DB,
  type Database,
  type Executor,
  rows,
} from '../../platform/db/database.js';
import { Zod } from '../../platform/http/zod.js';
import { newId } from '../../platform/ids.js';
import {
  type HandlerContext,
  OutboxBus,
} from '../../platform/outbox/outbox.js';
import { RealtimeService } from '../../platform/realtime/realtime.service.js';
import {
  type AuthUser,
  CurrentUser,
} from '../../platform/security/auth.guard.js';
import { ProfileModule } from '../profile/profile.module.js';
import { ProfileService } from '../profile/profile.service.js';

export type NotificationKind =
  | 'join_request'
  | 'approved'
  | 'declined'
  | 'joined'
  | 'cancelled'
  | 'reminder'
  | 'message'
  | 'new_activity'
  | 'verification'
  | 'system';

type NewNotification = {
  userId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  activityId?: string;
  conversationId?: string;
  actorId?: string;
};

/** In-app inbox. Everything here is created by outbox handlers — never inline in a request. */
@Injectable()
export class NotificationsService implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(OutboxBus) private readonly bus: OutboxBus,
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
    @Inject(ProfileService) private readonly profiles: ProfileService,
  ) {}

  onModuleInit() {
    const name = async (tx: Executor, userId: string) =>
      (await this.profiles.summaries([userId], userId, tx))[0]?.name ??
      'Someone';

    this.bus.on('activity.join_requested', async (e, ctx) => {
      await this.create(ctx, {
        userId: e.hostId,
        kind: 'join_request',
        title: `${await name(ctx.tx, e.userId)} wants to join`,
        body: `${e.title} · approve or decline`,
        activityId: e.activityId,
        actorId: e.userId,
      });
    });
    this.bus.on('activity.joined', async (e, ctx) => {
      await this.create(ctx, {
        userId: e.hostId,
        kind: 'joined',
        title: `${await name(ctx.tx, e.userId)} joined`,
        body: e.title,
        activityId: e.activityId,
        actorId: e.userId,
      });
    });
    this.bus.on('activity.request_approved', async (e, ctx) => {
      await this.resolveRequest(ctx.tx, e.activityId, e.userId, 'approved');
      await this.create(ctx, {
        userId: e.userId,
        kind: 'approved',
        title: `${e.hostName} let you in 🎉`,
        body: `${e.title} · the exact spot is now unlocked`,
        activityId: e.activityId,
      });
    });
    this.bus.on('activity.request_declined', async (e, ctx) => {
      await this.resolveRequest(ctx.tx, e.activityId, e.userId, 'declined');
      await this.create(ctx, {
        userId: e.userId,
        kind: 'declined',
        title: 'Not this time',
        body: `${e.title} is full or not the right fit. Plenty more nearby.`,
        activityId: e.activityId,
      });
    });
    this.bus.on('activity.cancelled', async (e, ctx) => {
      for (const userId of e.participantIds) {
        await this.create(ctx, {
          userId,
          kind: 'cancelled',
          title: 'Plan cancelled',
          body: `${e.title} was cancelled by the host.`,
          activityId: e.activityId,
        });
      }
    });
    this.bus.on('verification.completed', async (e, ctx) => {
      await this.create(ctx, {
        userId: e.userId,
        kind: 'verification',
        title: e.type === 'photo' ? 'Photo verified 📸' : 'ID verified 🛡️',
        body: 'Your badge is live on your profile.',
      });
    });
    this.bus.on('account.export_requested', async (e, ctx) => {
      await this.create(ctx, {
        userId: e.userId,
        kind: 'system',
        title: 'Data export requested',
        body: "We're preparing your file and will let you know when it's ready.",
      });
    });
    this.bus.on('activity.checked_in', async (e, ctx) => {
      if (e.userId === e.hostId) return;
      await this.create(ctx, {
        userId: e.hostId,
        kind: 'system',
        title: `${await name(ctx.tx, e.userId)} checked in`,
        body: e.title,
        activityId: e.activityId,
        actorId: e.userId,
      });
    });
    this.bus.on('safety.plan_shared', async (e, ctx) => {
      await this.create(ctx, {
        userId: e.userId,
        kind: 'system',
        title: 'Plan shared with trusted contact',
        body: `${e.title} · link sent securely`,
        activityId: e.activityId,
      });
    });
    this.bus.on('safety.sos', async (e, ctx) => {
      await this.create(ctx, {
        userId: e.userId,
        kind: 'system',
        title: 'SOS alert sent',
        body: 'Your trusted contact was notified. Stay safe.',
        activityId: e.activityId,
      });
    });
    this.bus.on('activity.reminder', async (e, ctx) => {
      for (const userId of e.participantIds) {
        await this.create(ctx, {
          userId,
          kind: 'reminder',
          title: 'Starting soon',
          body: `${e.title} · about an hour`,
          activityId: e.activityId,
        });
      }
    });
  }

  /** Idempotent per (user, kind, activity, actor) within a minute, since the outbox is at-least-once. */
  private async create(ctx: HandlerContext, n: NewNotification) {
    const id = newId();
    const inserted = await rows<{ id: string; createdAt: string | Date }>(
      ctx.tx,
      sql`INSERT INTO notifications.notifications (id, user_id, kind, title, body, activity_id, conversation_id, actor_id)
          SELECT ${id}::uuid, ${n.userId}::uuid, ${n.kind}::text, ${n.title}::text, ${n.body}::text,
                 ${n.activityId ?? null}::uuid, ${n.conversationId ?? null}::uuid, ${n.actorId ?? null}::uuid
          WHERE NOT EXISTS (
            SELECT 1 FROM notifications.notifications
            WHERE user_id = ${n.userId} AND kind = ${n.kind} AND activity_id IS NOT DISTINCT FROM ${n.activityId ?? null}::uuid
              AND actor_id IS NOT DISTINCT FROM ${n.actorId ?? null}::uuid AND created_at > now() - interval '1 minute')
          RETURNING id, created_at AS "createdAt"`,
    );
    if (!inserted.length) return;
    // Same shape as GET /notifications (userId there is the person who triggered it).
    const dto = {
      id,
      kind: n.kind,
      title: n.title,
      body: n.body,
      activityId: n.activityId,
      conversationId: n.conversationId,
      userId: n.actorId,
      read: false,
      createdAt: new Date(inserted[0]!.createdAt).toISOString(),
    };
    ctx.after(() => {
      this.realtime.emitToUsers([n.userId], 'notification.created', dto);
      this.realtime.push(n.userId, n.title, n.body);
    });
  }

  private async resolveRequest(
    tx: Executor,
    activityId: string,
    userId: string,
    resolved: 'approved' | 'declined',
  ) {
    await tx.execute(
      sql`UPDATE notifications.notifications SET resolved = ${resolved}, read_at = coalesce(read_at, now())
          WHERE kind = 'join_request' AND activity_id = ${activityId} AND actor_id = ${userId}`,
    );
  }

  async list(userId: string, limit: number) {
    const list = await rows<{
      id: string;
      kind: NotificationKind;
      title: string;
      body: string;
      activityId: string | null;
      conversationId: string | null;
      actorId: string | null;
      resolved: string | null;
      readAt: string | null;
      createdAt: string | Date;
    }>(
      this.db,
      sql`SELECT id, kind, title, body, activity_id AS "activityId", conversation_id AS "conversationId", actor_id AS "actorId",
                 resolved, read_at AS "readAt", created_at AS "createdAt"
          FROM notifications.notifications WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT ${limit}`,
    );
    return list.map((n) => ({
      id: n.id,
      kind: n.kind,
      title: n.title,
      body: n.body,
      activityId: n.activityId ?? undefined,
      conversationId: n.conversationId ?? undefined,
      userId: n.actorId ?? undefined,
      resolved: n.resolved ?? undefined,
      read: !!n.readAt,
      createdAt: new Date(n.createdAt).toISOString(),
    }));
  }

  async markAllRead(userId: string) {
    await this.db.execute(
      sql`UPDATE notifications.notifications SET read_at = now() WHERE user_id = ${userId} AND read_at IS NULL`,
    );
  }

  async markRead(userId: string, id: string) {
    await this.db.execute(
      sql`UPDATE notifications.notifications SET read_at = coalesce(read_at, now()) WHERE id = ${id} AND user_id = ${userId}`,
    );
  }
}

const listSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const deviceSchema = z
  .object({
    token: z.string().min(8).max(4096),
    platform: z.enum(['ios', 'android', 'web']),
  })
  .strict();

@Controller('notifications')
class NotificationsController {
  constructor(
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
  ) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query(new Zod(listSchema)) q: z.infer<typeof listSchema>,
  ) {
    return this.notifications.list(user.id, q.limit);
  }

  @Post('read-all')
  @HttpCode(204)
  async readAll(@CurrentUser() user: AuthUser) {
    await this.notifications.markAllRead(user.id);
  }

  @Post('device-token')
  @HttpCode(204)
  async registerDevice(
    @CurrentUser() user: AuthUser,
    @Body(new Zod(deviceSchema)) body: z.infer<typeof deviceSchema>,
  ) {
    await this.realtime.registerDevice(user.id, body.token, body.platform);
  }

  @Post(':id/read')
  @HttpCode(204)
  async read(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.notifications.markRead(user.id, id);
  }
}

@Module({
  imports: [ProfileModule],
  controllers: [NotificationsController],
  providers: [NotificationsService],
})
export class NotificationsModule {}
