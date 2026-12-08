import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Server } from 'socket.io';

import { ENV, type Env } from '../../config/env.js';
import { DB, type Database, rows } from '../db/database.js';
import { RedisService } from '../redis/redis.service.js';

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
    @Inject(RedisService) private readonly redis: RedisService,
  ) {}

  attach(io: Server) {
    this.io = io;
  }

  async connected(userId: string) {
    this.online.set(userId, (this.online.get(userId) ?? 0) + 1);
    const client = this.redis.optional;
    if (client) {
      await client.set(`presence:${userId}`, '1', { EX: 90 }).catch(() => undefined);
    }
  }

  async disconnected(userId: string) {
    const n = (this.online.get(userId) ?? 1) - 1;
    if (n <= 0) this.online.delete(userId);
    else this.online.set(userId, n);
    const client = this.redis.optional;
    if (client && n <= 0) {
      await client.del(`presence:${userId}`).catch(() => undefined);
    }
  }

  /** Local-instance presence; Redis heartbeats when multi-instance. */
  isOnline(userId: string) {
    return this.online.has(userId);
  }

  async isOnlineAsync(userId: string) {
    if (this.online.has(userId)) return true;
    const client = this.redis.optional;
    if (!client) return false;
    return Boolean(await client.exists(`presence:${userId}`).catch(() => 0));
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
    void this.deliverPush(userId, title, body);
  }

  private async deliverPush(userId: string, title: string, body: string) {
    try {
      if (await this.isOnlineAsync(userId)) return;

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

      const expoTokens = tokens
        .map((t) => t.token)
        .filter((t) => t.startsWith('ExponentPushToken') || t.startsWith('ExpoPushToken'));

      if (!expoTokens.length) {
        this.log.debug(`push → ${tokens.length} non-Expo token(s) for ${userId.slice(0, 8)}…`);
        return;
      }

      const messages = expoTokens.map((to) => ({
        to,
        title,
        body: body.slice(0, 180),
        sound: 'default' as const,
        priority: 'high' as const,
        channelId: 'default',
      }));

      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      };
      if (this.env.EXPO_ACCESS_TOKEN) {
        headers.Authorization = `Bearer ${this.env.EXPO_ACCESS_TOKEN}`;
      } else if (this.env.NODE_ENV === 'production') {
        this.log.warn('EXPO_ACCESS_TOKEN unset — skipping push in production');
        return;
      }

      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers,
        body: JSON.stringify(messages),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Expo push HTTP ${res.status}: ${text.slice(0, 200)}`);
      }
      this.log.log(`Expo push sent to ${expoTokens.length} device(s) (${title})`);
    } catch (err) {
      this.log.warn(
        `push failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
