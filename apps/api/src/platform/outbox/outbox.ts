import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { ENV, type Env } from '../../config/env.js';
import { DB, type Database, type Executor, rows } from '../db/database.js';
import { newId } from '../ids.js';

/** Every async side effect in the app, with its payload. */
export type DomainEvents = {
  'activity.join_requested': {
    activityId: string;
    userId: string;
    hostId: string;
    title: string;
  };
  'activity.request_approved': {
    activityId: string;
    userId: string;
    title: string;
    hostName: string;
  };
  'activity.request_declined': {
    activityId: string;
    userId: string;
    title: string;
  };
  'activity.joined': {
    activityId: string;
    userId: string;
    hostId: string;
    title: string;
  };
  'activity.cancelled': {
    activityId: string;
    title: string;
    participantIds: string[];
  };
  'message.created': {
    conversationId: string;
    messageId: string;
    senderId: string;
    memberIds: string[];
    preview: string;
    createdAt: string;
  };
  'verification.completed': { userId: string; type: 'photo' | 'id' };
  'account.export_requested': { userId: string };
  'account.deleted': { userId: string };
  'safety.plan_shared': {
    userId: string;
    activityId: string;
    title: string;
    shareUrl: string;
    contactPhoneHint: string;
  };
  'safety.sos': {
    userId: string;
    activityId?: string;
    note: string;
    contactPhoneHint: string;
  };
  'activity.checked_in': {
    activityId: string;
    userId: string;
    hostId: string;
    title: string;
  };
  'activity.reminder': {
    activityId: string;
    title: string;
    startsAt: string;
    participantIds: string[];
  };
  'media.uploaded': {
    photoId: string;
    userId: string;
    storageKey: string;
  };
};
export type EventType = keyof DomainEvents;

export type HandlerContext = {
  /** Use this for every DB write — it's the relay's transaction. */
  tx: Executor;
  /** Runs after the transaction commits (sockets, push) so nothing fires for rolled-back work. */
  after: (fn: () => void | Promise<void>) => void;
};
type Handler<E extends EventType> = (
  payload: DomainEvents[E],
  ctx: HandlerContext,
) => Promise<void>;

/** Write side: call inside the same transaction as the state change. */
export async function enqueue<E extends EventType>(
  tx: Executor,
  type: E,
  payload: DomainEvents[E],
) {
  await tx.execute(
    sql`INSERT INTO platform.outbox (id, event_type, payload) VALUES (${newId()}, ${type}, ${JSON.stringify(payload)}::jsonb)`,
  );
}

@Injectable()
export class OutboxBus {
  private readonly handlers = new Map<EventType, Handler<EventType>[]>();

  on<E extends EventType>(type: E, handler: Handler<E>) {
    const list = this.handlers.get(type) ?? [];
    list.push(handler as unknown as Handler<EventType>);
    this.handlers.set(type, list);
  }

  handlersFor(type: string) {
    return this.handlers.get(type as EventType) ?? [];
  }
}

/**
 * Relay: claims pending rows with FOR UPDATE SKIP LOCKED (safe with many workers), runs handlers,
 * marks them published. Failures retry with the attempt count recorded; after 10 they're parked
 * for inspection (dead-letter). At-least-once — handlers must be idempotent.
 */
@Injectable()
export class OutboxRelay
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly log = new Logger('Outbox');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(OutboxBus) private readonly bus: OutboxBus,
  ) {}

  onApplicationBootstrap() {
    if (this.env.ROLE === 'api' || this.env.NODE_ENV === 'test') return; // tests drain explicitly
    this.timer = setInterval(() => void this.drain(), this.env.OUTBOX_POLL_MS);
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Processes everything pending. Returns how many events were handled. */
  async drain(batch = 50): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let total = 0;
    try {
      for (;;) {
        const afterCommit: (() => void | Promise<void>)[] = [];
        const handled = await this.db.transaction(async (tx) => {
          const events = await rows<{
            id: string;
            event_type: string;
            payload: unknown;
          }>(
            tx,
            sql`SELECT id, event_type, payload FROM platform.outbox
                WHERE published_at IS NULL AND attempts < 10
                ORDER BY created_at LIMIT ${batch} FOR UPDATE SKIP LOCKED`,
          );
          for (const ev of events) {
            const payload =
              typeof ev.payload === 'string'
                ? JSON.parse(ev.payload)
                : ev.payload;
            const local: (() => void | Promise<void>)[] = [];
            try {
              for (const h of this.bus.handlersFor(ev.event_type)) {
                await h(payload as never, {
                  tx,
                  after: (fn) => local.push(fn),
                });
              }
              await tx.execute(
                sql`UPDATE platform.outbox SET published_at = now(), attempts = attempts + 1 WHERE id = ${ev.id}`,
              );
              afterCommit.push(...local);
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              this.log.warn(`${ev.event_type} ${ev.id} failed: ${msg}`);
              await tx.execute(
                sql`UPDATE platform.outbox SET attempts = attempts + 1, last_error = ${msg.slice(0, 500)} WHERE id = ${ev.id}`,
              );
            }
          }
          return events.length;
        });
        for (const fn of afterCommit) {
          try {
            await fn();
          } catch (err) {
            this.log.warn(
              `after-commit hook failed: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }
        total += handled;
        if (handled < batch) break;
      }
    } finally {
      this.running = false;
    }
    return total;
  }
}
