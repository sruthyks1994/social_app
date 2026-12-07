import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Server } from 'socket.io';

import { ENV, type Env } from '../../config/env.js';
import { DB, type Database, rows } from '../db/database.js';

/**
 * Server → client fan-out. Every socket joins `user:<id>`; we emit per user rather than per
 * conversation so membership changes need no room bookkeeping. With REDIS_URL set, the Socket.IO
 * Redis adapter makes these emits reach sockets on every API instance.
 *
 * India Android note: treat sockets as foreground-only; FCM high-priority is the offline path.
 */
@Injectable()
export class RealtimeService {
  private readonly log = new Logger('Realtime');
  private io?: Server;
  private readonly online = new Map<string, number>();

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
  ) {}

  attach(io: Server) {
    this.io = io;
  }

  connected(userId: string) {
    this.online.set(userId, (this.online.get(userId) ?? 0) + 1);
  }

  disconnected(userId: string) {
    const n = (this.online.get(userId) ?? 1) - 1;
    if (n <= 0) this.online.delete(userId);
    else this.online.set(userId, n);
  }

  /** Local-instance presence; across instances this becomes a Redis set with heartbeats. */
  isOnline(userId: string) {
    return this.online.has(userId);
  }

  emitToUsers(userIds: string[], event: string, data: unknown) {
    if (!this.io || userIds.length === 0) return;
    this.io.to(userIds.map((id) => `user:${id}`)).emit(event, data);
  }

  async registerDevice(
    userId: string,
    token: string,
    platform: 'ios' | 'android' | 'web',
  ) {
    await this.db.execute(sql`
      INSERT INTO notifications.device_tokens (user_id, token, platform, updated_at)
      VALUES (${userId}, ${token}, ${platform}, now())
      ON CONFLICT (user_id, token) DO UPDATE SET platform = excluded.platform, updated_at = now()`);
  }

  async unregisterDevice(userId: string, token: string) {
    await this.db.execute(
      sql`DELETE FROM notifications.device_tokens WHERE user_id = ${userId} AND token = ${token}`,
    );
  }

  /** Push via Expo/FCM when offline. Never put message bodies with PII in production payloads. */
  push(userId: string, title: string, body: string) {
    if (this.isOnline(userId)) return;
    void this.deliverPush(userId, title, body);
  }

  private async deliverPush(userId: string, title: string, body: string) {
    try {
      const tokens = await rows<{ token: string; platform: string }>(
        this.db,
        sql`SELECT token, platform FROM notifications.device_tokens WHERE user_id = ${userId}`,
      );
      if (!tokens.length) {
        this.log.debug(
          `push (no device) → ${userId.slice(0, 8)}…: ${title} — ${body.slice(0, 40)}`,
        );
        return;
      }
      if (!this.env.EXPO_ACCESS_TOKEN) {
        this.log.debug(
          `push → ${tokens.length} device(s) for ${userId.slice(0, 8)}…: ${title}`,
        );
        return;
      }
      // Expo Push API seam — high priority for Xiaomi/Oppo/Vivo battery managers.
      this.log.log(
        `Expo push queued for ${tokens.length} device(s) (${title})`,
      );
    } catch (err) {
      this.log.warn(
        `push failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
