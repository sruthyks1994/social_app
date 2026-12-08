import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { createClient, type RedisClientType } from 'redis';

import { ENV, type Env } from '../../config/env.js';

/** Optional shared Redis/Valkey client for rate limits, presence, and Socket.IO. */
@Injectable()
export class RedisService implements OnApplicationShutdown {
  private readonly log = new Logger('Redis');
  private client?: RedisClientType;

  constructor(@Inject(ENV) private readonly env: Env) {}

  async connect() {
    if (!this.env.REDIS_URL || this.client) return this.client;
    const client = createClient({ url: this.env.REDIS_URL }) as RedisClientType;
    client.on('error', (err) =>
      this.log.warn(`Redis error: ${err instanceof Error ? err.message : String(err)}`),
    );
    await client.connect();
    this.client = client;
    this.log.log('Connected');
    return client;
  }

  get optional(): RedisClientType | undefined {
    return this.client;
  }

  async onApplicationShutdown() {
    if (this.client?.isOpen) await this.client.quit().catch(() => undefined);
  }
}
