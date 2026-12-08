import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  Module,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';

import { ENV, type Env } from '../../config/env.js';
import {
  DB,
  type Database,
  type Executor,
  one,
} from '../../platform/db/database.js';
import { RateLimiter } from '../../platform/http/rate-limit.js';
import { Zod } from '../../platform/http/zod.js';
import { newId } from '../../platform/ids.js';
import { OtpProvider } from '../../platform/otp/otp.provider.js';
import { enqueue } from '../../platform/outbox/outbox.js';
import { normalizePhone } from '../../platform/phone.js';
import { RedisService } from '../../platform/redis/redis.service.js';
import {
  type AuthUser,
  CurrentUser,
  Public,
} from '../../platform/security/auth.guard.js';
import { CryptoService } from '../../platform/security/crypto.service.js';
import { TokensService } from '../../platform/security/tokens.service.js';
import { ProfileModule } from '../profile/profile.module.js';
import { ProfileService } from '../profile/profile.service.js';
import {
  VerificationModule,
  VerificationService,
} from '../verification/verification.module.js';

export { normalizePhone } from '../../platform/phone.js';

const OTP_TTL_SEC = 300;
const OTP_MAX_ATTEMPTS = 5;

@Injectable()
export class IdentityService {
  private readonly log = new Logger('Identity');
  // Per-number limits stop SMS-pumping fraud and brute force; per-IP limits stop enumeration.
  private readonly otpPerPhone: RateLimiter;
  private readonly otpPerIp: RateLimiter;
  private readonly verifyPerPhone: RateLimiter;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(CryptoService) private readonly crypto: CryptoService,
    @Inject(TokensService) private readonly tokens: TokensService,
    @Inject(ProfileService) private readonly profiles: ProfileService,
    @Inject(VerificationService)
    private readonly verification: VerificationService,
    @Inject(OtpProvider) private readonly otp: OtpProvider,
    @Inject(RedisService) redis: RedisService,
  ) {
    const source = () => redis.optional;
    this.otpPerPhone = new RateLimiter(5, 10 * 60_000, source, 'otp:phone');
    this.otpPerIp = new RateLimiter(
      env.OTP_IP_LIMIT_PER_HOUR,
      60 * 60_000,
      source,
      'otp:ip',
    );
    this.verifyPerPhone = new RateLimiter(10, 10 * 60_000, source, 'otp:verify');
  }

  async requestOtp(rawPhone: string, ip: string) {
    const phone = normalizePhone(rawPhone);
    if (!phone) throw new BadRequestException('Enter a valid mobile number.');
    await this.otpPerIp.consumeAsync(`ip:${ip}`);
    await this.otpPerPhone.consumeAsync(
      `phone:${phone}`,
      'Too many codes sent to this number. Try again in 10 minutes.',
    );

    const code =
      this.env.NODE_ENV !== 'production' && this.env.DEV_FIXED_OTP
        ? this.env.DEV_FIXED_OTP
        : this.crypto.otpCode();
    const id = newId();
    await this.db.execute(
      sql`INSERT INTO identity.otp_challenges (id, phone_hmac, code_hash, expires_at)
          VALUES (${id}, ${this.crypto.blindIndex(phone)}, ${this.crypto.hashSecret(`${id}:${code}`)}, now() + make_interval(secs => ${OTP_TTL_SEC}))`,
    );

    const delivery = await this.otp.send(phone, code);
    return {
      expiresInSec: OTP_TTL_SEC,
      channel: delivery.channel,
      ...(this.env.NODE_ENV !== 'production' ? { devCode: code } : {}),
    };
  }

  async verifyOtp(rawPhone: string, code: string, deviceName?: string) {
    const phone = normalizePhone(rawPhone);
    if (!phone) throw new BadRequestException('Enter a valid mobile number.');
    await this.verifyPerPhone.consumeAsync(`verify:${phone}`);
    const phoneHmac = this.crypto.blindIndex(phone);

    const challenge = await one<{
      id: string;
      codeHash: string;
      attempts: number;
    }>(
      this.db,
      sql`SELECT id, code_hash AS "codeHash", attempts FROM identity.otp_challenges
          WHERE phone_hmac = ${phoneHmac} AND consumed_at IS NULL AND expires_at > now()
          ORDER BY created_at DESC LIMIT 1`,
    );
    if (!challenge)
      throw new BadRequestException('That code expired. Request a new one.');
    if (challenge.attempts >= OTP_MAX_ATTEMPTS)
      throw new HttpException(
        'Too many wrong codes. Request a new one.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    if (
      !this.crypto.safeEqual(
        challenge.codeHash,
        this.crypto.hashSecret(`${challenge.id}:${code}`),
      )
    ) {
      await this.db.execute(
        sql`UPDATE identity.otp_challenges SET attempts = attempts + 1 WHERE id = ${challenge.id}`,
      );
      throw new BadRequestException("That code isn't right.");
    }

    const { userId, isNew } = await this.db.transaction(async (tx) => {
      const consumed = await one(
        tx,
        sql`UPDATE identity.otp_challenges SET consumed_at = now() WHERE id = ${challenge.id} AND consumed_at IS NULL RETURNING id`,
      );
      if (!consumed)
        throw new BadRequestException('That code was already used.');

      const existing = await one<{ userId: string; status: string }>(
        tx,
        sql`SELECT u.id AS "userId", u.status FROM identity.phone_numbers pn JOIN identity.users u ON u.id = pn.user_id WHERE pn.phone_hmac = ${phoneHmac}`,
      );
      if (existing) {
        if (existing.status === 'banned' || existing.status === 'suspended')
          throw new ForbiddenException(
            'This account is restricted. Contact support.',
          );
        if (existing.status === 'deleted') {
          // Signing back in within the grace period cancels deletion.
          await tx.execute(
            sql`UPDATE identity.users SET status = 'active', deleted_at = NULL WHERE id = ${existing.userId}`,
          );
        }
        return { userId: existing.userId, isNew: false };
      }
      return { userId: await this.createUser(tx, phone), isNew: true };
    });

    const tokens = await this.db.transaction((tx) =>
      this.createSession(tx, userId, newId(), deviceName),
    );
    return { ...tokens, isNew, user: await this.profiles.me(userId) };
  }

  /** Creates an account for a verified phone number (also used by the seed script). */
  async createUser(tx: Executor, phoneE164: string): Promise<string> {
    const id = newId();
    await tx.execute(sql`INSERT INTO identity.users (id) VALUES (${id})`);
    await tx.execute(
      sql`INSERT INTO identity.phone_numbers (user_id, phone_encrypted, phone_hmac, verified_at)
          VALUES (${id}, ${this.crypto.encrypt(phoneE164)}, ${this.crypto.blindIndex(phoneE164)}, now())`,
    );
    await this.profiles.createDefaults(tx, id);
    await this.verification.recordPhone(tx, id);
    return id;
  }

  async userIdForPhone(phoneE164: string): Promise<string | undefined> {
    const r = await one<{ userId: string }>(
      this.db,
      sql`SELECT user_id AS "userId" FROM identity.phone_numbers WHERE phone_hmac = ${this.crypto.blindIndex(phoneE164)}`,
    );
    return r?.userId;
  }

  async refresh(refreshToken: string) {
    const hash = this.crypto.hashSecret(refreshToken);
    // Errors roll a transaction back, so the theft response (revoking the family) is decided inside
    // the transaction but committed before we reject the request.
    const outcome = await this.db.transaction(async (tx) => {
      const s = await one<{
        id: string;
        userId: string;
        familyId: string;
        revoked: boolean;
        expired: boolean;
        deviceName: string | null;
        status: string;
      }>(
        tx,
        sql`SELECT s.id, s.user_id AS "userId", s.family_id AS "familyId", s.device_name AS "deviceName",
                   (s.revoked_at IS NOT NULL OR s.replaced_by IS NOT NULL) AS revoked, s.expires_at <= now() AS expired, u.status
            FROM identity.sessions s JOIN identity.users u ON u.id = s.user_id
            WHERE s.refresh_token_hash = ${hash} FOR UPDATE OF s`,
      );
      if (!s) return { error: 'Session not found' } as const;
      if (s.revoked) {
        // A rotated token came back: assume theft and end every session in the family.
        await tx.execute(
          sql`UPDATE identity.sessions SET revoked_at = coalesce(revoked_at, now()) WHERE family_id = ${s.familyId}`,
        );
        this.log.warn(
          `refresh token reuse detected for user ${s.userId.slice(0, 8)}…; family revoked`,
        );
        return { error: 'Session revoked' } as const;
      }
      if (s.expired || s.status !== 'active')
        return { error: 'Session expired' } as const;
      const next = await this.createSession(
        tx,
        s.userId,
        s.familyId,
        s.deviceName ?? undefined,
      );
      await tx.execute(
        sql`UPDATE identity.sessions SET revoked_at = now(), replaced_by = ${next.sessionId} WHERE id = ${s.id}`,
      );
      return { session: next } as const;
    });
    if ('error' in outcome) throw new UnauthorizedException(outcome.error);
    return outcome.session;
  }

  async logout(sessionId: string) {
    await this.db.execute(
      sql`UPDATE identity.sessions SET revoked_at = coalesce(revoked_at, now())
          WHERE family_id = (SELECT family_id FROM identity.sessions WHERE id = ${sessionId})`,
    );
  }

  /** Soft delete with a 30-day grace period; a purge job hard-deletes afterwards. */
  async deleteAccount(userId: string) {
    await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`UPDATE identity.users SET status = 'deleted', deleted_at = now() WHERE id = ${userId}`,
      );
      await tx.execute(
        sql`UPDATE identity.sessions SET revoked_at = coalesce(revoked_at, now()) WHERE user_id = ${userId}`,
      );
      await enqueue(tx, 'account.deleted', { userId });
    });
  }

  async requestExport(userId: string) {
    await this.db.transaction((tx) =>
      enqueue(tx, 'account.export_requested', { userId }),
    );
  }

  private async createSession(
    tx: Executor,
    userId: string,
    familyId: string,
    deviceName?: string,
  ) {
    const sessionId = newId();
    const refreshToken = this.crypto.randomToken();
    await tx.execute(
      sql`INSERT INTO identity.sessions (id, user_id, family_id, refresh_token_hash, device_name, expires_at)
          VALUES (${sessionId}, ${userId}, ${familyId}, ${this.crypto.hashSecret(refreshToken)}, ${deviceName ?? null},
                  now() + make_interval(days => ${this.env.REFRESH_TOKEN_TTL_DAYS}))`,
    );
    const accessToken = await this.tokens.signAccess({
      sub: userId,
      sid: sessionId,
    });
    return {
      accessToken,
      refreshToken,
      expiresIn: this.env.ACCESS_TOKEN_TTL_SEC,
      sessionId,
    };
  }
}

const phoneSchema = z.object({ phone: z.string().min(8).max(20) }).strict();
const verifySchema = z
  .object({
    phone: z.string().min(8).max(20),
    code: z.string().regex(/^\d{6}$/),
    deviceName: z.string().max(60).optional(),
  })
  .strict();
const refreshSchema = z
  .object({ refreshToken: z.string().min(20).max(200) })
  .strict();

@Controller()
class IdentityController {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  @Public()
  @Post('auth/otp/request')
  @HttpCode(200)
  request(
    @Body(new Zod(phoneSchema)) body: z.infer<typeof phoneSchema>,
    @Req() req: Request,
  ) {
    return this.identity.requestOtp(body.phone, req.ip ?? 'unknown');
  }

  @Public()
  @Post('auth/otp/verify')
  @HttpCode(200)
  async verify(
    @Body(new Zod(verifySchema)) body: z.infer<typeof verifySchema>,
  ) {
    const { sessionId: _sid, ...out } = await this.identity.verifyOtp(
      body.phone,
      body.code,
      body.deviceName,
    );
    return out;
  }

  @Public()
  @Post('auth/refresh')
  @HttpCode(200)
  async refresh(
    @Body(new Zod(refreshSchema)) body: z.infer<typeof refreshSchema>,
  ) {
    const { sessionId: _sid, ...out } = await this.identity.refresh(
      body.refreshToken,
    );
    return out;
  }

  @Post('auth/logout')
  @HttpCode(204)
  async logout(@CurrentUser() user: AuthUser) {
    await this.identity.logout(user.sessionId);
  }

  @Post('me/export')
  @HttpCode(202)
  async export(@CurrentUser() user: AuthUser) {
    await this.identity.requestExport(user.id);
    return { status: 'requested' };
  }

  @Delete('me')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser) {
    await this.identity.deleteAccount(user.id);
  }
}

@Module({
  imports: [ProfileModule, VerificationModule],
  controllers: [IdentityController],
  providers: [IdentityService],
  exports: [IdentityService],
})
export class IdentityModule {}
