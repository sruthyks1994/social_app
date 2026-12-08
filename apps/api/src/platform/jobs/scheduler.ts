import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { ENV, type Env } from '../../config/env.js';
import { DB, type Database, rows } from '../db/database.js';
import { enqueue, OutboxRelay } from '../outbox/outbox.js';

/**
 * Worker-only scheduled jobs: plan reminders (~1h before start) and hard-delete of accounts
 * past the 30-day grace period. Uses Postgres as the lock/source of truth (no BullMQ required yet).
 */
@Injectable()
export class JobScheduler
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly log = new Logger('Jobs');
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(OutboxRelay) private readonly relay: OutboxRelay,
  ) {}

  onApplicationBootstrap() {
    if (this.env.ROLE === 'api' || this.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick(), this.env.JOB_POLL_MS);
    void this.tick();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    try {
      await this.sendReminders();
      await this.purgeDeletedAccounts();
      await this.relay.drain(20);
    } catch (err) {
      this.log.warn(
        `job tick failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** Activities starting in 45–75 minutes that have not been reminded yet. */
  private async sendReminders() {
    const due = await rows<{
      id: string;
      title: string;
      startsAt: string | Date;
    }>(
      this.db,
      sql`SELECT id, title, starts_at AS "startsAt"
          FROM activity.activities
          WHERE status = 'published'
            AND reminder_sent_at IS NULL
            AND starts_at BETWEEN now() + interval '45 minutes' AND now() + interval '75 minutes'
          ORDER BY starts_at
          LIMIT 50`,
    );
    for (const a of due) {
      await this.db.transaction(async (tx) => {
        const claimed = await rows<{ id: string }>(
          tx,
          sql`UPDATE activity.activities SET reminder_sent_at = now()
              WHERE id = ${a.id} AND reminder_sent_at IS NULL
              RETURNING id`,
        );
        if (!claimed.length) return;
        const members = await rows<{ userId: string }>(
          tx,
          sql`SELECT user_id AS "userId" FROM activity.participants
              WHERE activity_id = ${a.id} AND status = 'approved'`,
        );
        await enqueue(tx, 'activity.reminder', {
          activityId: a.id,
          title: a.title,
          startsAt: new Date(a.startsAt).toISOString(),
          participantIds: members.map((m) => m.userId),
        });
      });
    }
    if (due.length) {
      await this.markJob('activity.reminders', true, `${due.length} enqueued`);
      this.log.log(`Reminders enqueued for ${due.length} plan(s)`);
    }
  }

  /** Hard-anonymize accounts soft-deleted > 30 days ago. */
  private async purgeDeletedAccounts() {
    const doomed = await rows<{ id: string }>(
      this.db,
      sql`SELECT id FROM identity.users
          WHERE status = 'deleted'
            AND deleted_at IS NOT NULL
            AND deleted_at < now() - interval '30 days'
          LIMIT 25`,
    );
    for (const u of doomed) {
      await this.db.transaction(async (tx) => {
        await tx.execute(
          sql`UPDATE profile.profiles
              SET display_name = 'Deleted user', bio = '', photo_url = null, interests = '{}', updated_at = now()
              WHERE user_id = ${u.id}`,
        );
        await tx.execute(
          sql`DELETE FROM identity.phone_numbers WHERE user_id = ${u.id}`,
        );
        await tx.execute(
          sql`DELETE FROM identity.sessions WHERE user_id = ${u.id}`,
        );
        await tx.execute(
          sql`DELETE FROM identity.private_attributes WHERE user_id = ${u.id}`,
        );
        await tx.execute(
          sql`DELETE FROM discovery.user_locations WHERE user_id = ${u.id}`,
        );
        await tx.execute(
          sql`DELETE FROM discovery.vibes WHERE user_id = ${u.id}`,
        );
        await tx.execute(
          sql`DELETE FROM notifications.device_tokens WHERE user_id = ${u.id}`,
        );
        await tx.execute(
          sql`DELETE FROM safety.trusted_contacts WHERE user_id = ${u.id}`,
        );
        await tx.execute(
          sql`UPDATE identity.users SET deleted_at = coalesce(deleted_at, now()) WHERE id = ${u.id}`,
        );
      });
    }
    if (doomed.length) {
      await this.markJob('account.purge', true, `${doomed.length} purged`);
      this.log.log(`Purged ${doomed.length} deleted account(s)`);
    }
  }

  private async markJob(name: string, ok: boolean, detail: string) {
    await this.db.execute(sql`
      INSERT INTO platform.job_runs (job_name, last_run_at, last_ok, detail)
      VALUES (${name}, now(), ${ok}, ${detail})
      ON CONFLICT (job_name) DO UPDATE
        SET last_run_at = now(), last_ok = excluded.last_ok, detail = excluded.detail`);
  }
}
