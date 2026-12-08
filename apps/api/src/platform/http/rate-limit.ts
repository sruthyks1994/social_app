import { HttpException, HttpStatus } from '@nestjs/common';
import type { RedisClientType } from 'redis';

type RedisSource = RedisClientType | (() => RedisClientType | undefined) | undefined;

/**
 * Fixed-window limiter. `consume` is always in-memory (fine for single-instance and
 * non-critical routes). `consumeAsync` prefers Redis/Valkey when configured so OTP and
 * other hot paths stay correct across API replicas.
 */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly redisSource?: RedisSource,
    private readonly prefix = 'rl',
  ) {}

  private redis(): RedisClientType | undefined {
    if (!this.redisSource) return undefined;
    return typeof this.redisSource === 'function'
      ? this.redisSource()
      : this.redisSource;
  }

  consume(key: string, message = 'Too many attempts. Try again in a bit.') {
    this.consumeMemory(key, message);
  }

  async consumeAsync(
    key: string,
    message = 'Too many attempts. Try again in a bit.',
  ) {
    const redis = this.redis();
    if (redis) return this.consumeRedis(redis, key, message);
    this.consumeMemory(key, message);
  }

  private consumeMemory(key: string, message: string) {
    const now = Date.now();
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      if (this.hits.size > 50_000) this.sweep(now);
      return;
    }
    entry.count += 1;
    if (entry.count > this.limit) {
      throw new HttpException(
        { message, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async consumeRedis(
    redis: RedisClientType,
    key: string,
    message: string,
  ) {
    const redisKey = `${this.prefix}:${key}`;
    const count = await redis.incr(redisKey);
    if (count === 1) {
      await redis.pExpire(redisKey, this.windowMs);
    }
    if (count > this.limit) {
      const ttl = await redis.pTTL(redisKey);
      throw new HttpException(
        {
          message,
          retryAfterSec: Math.max(
            1,
            Math.ceil((ttl > 0 ? ttl : this.windowMs) / 1000),
          ),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private sweep(now: number) {
    for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
  }
}
