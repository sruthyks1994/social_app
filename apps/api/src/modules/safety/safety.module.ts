import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';

import {
  DB,
  type Database,
  type Executor,
  one,
  rows,
} from '../../platform/db/database.js';
import { Zod } from '../../platform/http/zod.js';
import { RateLimiter } from '../../platform/http/rate-limit.js';
import { newId } from '../../platform/ids.js';
import { OtpProvider } from '../../platform/otp/otp.provider.js';
import { enqueue } from '../../platform/outbox/outbox.js';
import {
  type AuthUser,
  CurrentUser,
  Public,
} from '../../platform/security/auth.guard.js';
import { normalizePhone } from '../../platform/phone.js';
import { CryptoService } from '../../platform/security/crypto.service.js';

/** Blocks, reports, trusted contacts, plan shares and SOS. */
@Injectable()
export class SafetyService {
  private readonly log = new Logger('Safety');

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CryptoService) private readonly crypto: CryptoService,
    @Inject(OtpProvider) private readonly otp: OtpProvider,
  ) {}

  async isBlockedEitherWay(
    a: string,
    b: string,
    ex: Executor = this.db,
  ): Promise<boolean> {
    const r = await one<{ x: number }>(
      ex,
      sql`SELECT 1 AS x FROM safety.blocks WHERE (blocker_id = ${a} AND blocked_id = ${b}) OR (blocker_id = ${b} AND blocked_id = ${a}) LIMIT 1`,
    );
    return !!r;
  }

  /** Everyone the viewer must not see: people they blocked and people who blocked them. */
  async hiddenFrom(
    viewerId: string,
    ex: Executor = this.db,
  ): Promise<string[]> {
    const r = await rows<{ id: string }>(
      ex,
      sql`SELECT blocked_id AS id FROM safety.blocks WHERE blocker_id = ${viewerId}
          UNION SELECT blocker_id AS id FROM safety.blocks WHERE blocked_id = ${viewerId}`,
    );
    return r.map((x) => x.id);
  }

  async block(blockerId: string, blockedId: string) {
    if (blockerId === blockedId) throw new NotFoundException();
    const exists = await one(
      this.db,
      sql`SELECT 1 FROM identity.users WHERE id = ${blockedId}`,
    );
    if (!exists) throw new NotFoundException('User not found');
    await this.db.execute(
      sql`INSERT INTO safety.blocks (blocker_id, blocked_id) VALUES (${blockerId}, ${blockedId}) ON CONFLICT DO NOTHING`,
    );
  }

  async unblock(blockerId: string, blockedId: string) {
    await this.db.execute(
      sql`DELETE FROM safety.blocks WHERE blocker_id = ${blockerId} AND blocked_id = ${blockedId}`,
    );
  }

  async blockedByMe(userId: string): Promise<string[]> {
    const r = await rows<{ id: string }>(
      this.db,
      sql`SELECT blocked_id AS id FROM safety.blocks WHERE blocker_id = ${userId} ORDER BY created_at DESC`,
    );
    return r.map((x) => x.id);
  }

  async report(reporterId: string, input: ReportInput) {
    const id = newId();
    await this.db.execute(
      sql`INSERT INTO safety.reports (id, reporter_id, subject_type, subject_id, reason, details)
          VALUES (${id}, ${reporterId}, ${input.subjectType}, ${input.subjectId}, ${input.reason}, ${input.details ?? ''})`,
    );
    return {
      id,
      ackWithinHours: 24,
      resolveWithinDays: 15,
      message:
        'Report received. We acknowledge within 24 hours and aim to resolve within 15 days (IT Rules).',
    };
  }

  async getTrustedContact(userId: string) {
    const r = await one<{ name: string; updatedAt: string | Date }>(
      this.db,
      sql`SELECT name, updated_at AS "updatedAt" FROM safety.trusted_contacts WHERE user_id = ${userId}`,
    );
    if (!r) return null;
    return {
      name: r.name,
      updatedAt: new Date(r.updatedAt).toISOString(),
      // Phone never returned — only confirm one is on file.
      phoneOnFile: true,
    };
  }

  async setTrustedContact(
    userId: string,
    input: { name: string; phone: string },
  ) {
    const phone = normalizePhone(input.phone);
    if (!phone) throw new BadRequestException('Enter a valid mobile number.');
    await this.db.execute(sql`
      INSERT INTO safety.trusted_contacts (user_id, name, phone_encrypted, phone_hmac, updated_at)
      VALUES (${userId}, ${input.name.trim()}, ${this.crypto.encrypt(phone)}, ${this.crypto.blindIndex(phone)}, now())
      ON CONFLICT (user_id) DO UPDATE SET
        name = excluded.name,
        phone_encrypted = excluded.phone_encrypted,
        phone_hmac = excluded.phone_hmac,
        updated_at = now()`);
    return this.getTrustedContact(userId);
  }

  async clearTrustedContact(userId: string) {
    await this.db.execute(
      sql`DELETE FROM safety.trusted_contacts WHERE user_id = ${userId}`,
    );
  }

  private async requireTrusted(userId: string) {
    const r = await one<{
      name: string;
      phoneEncrypted: string;
    }>(
      this.db,
      sql`SELECT name, phone_encrypted AS "phoneEncrypted" FROM safety.trusted_contacts WHERE user_id = ${userId}`,
    );
    if (!r)
      throw new BadRequestException(
        'Add a trusted contact in Safety settings first.',
      );
    return {
      name: r.name,
      phone: this.crypto.decrypt(r.phoneEncrypted),
    };
  }

  /** Share “I'm at this meetup” with the trusted contact via WhatsApp/SMS OTP channel. */
  async sharePlan(userId: string, activityId: string) {
    const contact = await this.requireTrusted(userId);
    const plan = await one<{
      title: string;
      startsAt: string | Date;
      area: string;
      status: string;
      member: boolean;
    }>(
      this.db,
      sql`SELECT a.title, a.starts_at AS "startsAt", a.area, a.status,
                 EXISTS (SELECT 1 FROM activity.participants p
                         WHERE p.activity_id = a.id AND p.user_id = ${userId} AND p.status = 'approved') AS member
          FROM activity.activities a WHERE a.id = ${activityId}`,
    );
    if (!plan || !plan.member || plan.status !== 'published')
      throw new NotFoundException('Plan not found or you are not on it.');

    const id = newId();
    const token = this.crypto.randomToken(24);
    const expiresAt = new Date(Date.now() + 12 * 60 * 60_000);
    const shareUrl = `gather://share/${token}`;

    await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`INSERT INTO safety.plan_shares (id, user_id, activity_id, token, expires_at)
            VALUES (${id}, ${userId}, ${activityId}, ${token}, ${expiresAt.toISOString()})`,
      );
      await enqueue(tx, 'safety.plan_shared', {
        userId,
        activityId,
        title: plan.title,
        shareUrl,
        contactPhoneHint: `${contact.phone.slice(0, 3)}…${contact.phone.slice(-3)}`,
      });
    });

    const alert = `Gather safety: ${contact.name}, your contact is heading to "${plan.title}" in ${plan.area} around ${new Date(plan.startsAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}. Link: ${shareUrl}`;
    await this.otp.alert(contact.phone, alert);

    return {
      id,
      shareUrl,
      expiresAt: expiresAt.toISOString(),
      contactName: contact.name,
      plan: {
        title: plan.title,
        area: plan.area,
        startsAt: new Date(plan.startsAt).toISOString(),
      },
    };
  }

  async publicShare(token: string) {
    const r = await one<{
      title: string;
      area: string;
      startsAt: string | Date;
      durationMins: number;
      sharerName: string;
      expiresAt: string | Date;
    }>(
      this.db,
      sql`SELECT a.title, a.area, a.starts_at AS "startsAt", a.duration_mins AS "durationMins",
                 p.display_name AS "sharerName", s.expires_at AS "expiresAt"
          FROM safety.plan_shares s
          JOIN activity.activities a ON a.id = s.activity_id
          JOIN profile.profiles p ON p.user_id = s.user_id
          WHERE s.token = ${token} AND s.expires_at > now()`,
    );
    if (!r) throw new NotFoundException('This share link expired or is invalid.');
    return {
      sharerName: r.sharerName,
      title: r.title,
      area: r.area,
      startsAt: new Date(r.startsAt).toISOString(),
      durationMins: r.durationMins,
      expiresAt: new Date(r.expiresAt).toISOString(),
      note: 'Exact venue stays private. If you are worried, call them or emergency services.',
    };
  }

  async triggerSos(
    userId: string,
    input: { activityId?: string; lat?: number; lng?: number; note?: string },
  ) {
    const contact = await this.requireTrusted(userId);
    const id = newId();
    await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`INSERT INTO safety.sos_events (id, user_id, activity_id, lat, lng, note)
            VALUES (${id}, ${userId}, ${input.activityId ?? null}, ${input.lat ?? null},
                    ${input.lng ?? null}, ${input.note?.trim() ?? ''})`,
      );
      await enqueue(tx, 'safety.sos', {
        userId,
        activityId: input.activityId,
        note: input.note?.trim() ?? '',
        contactPhoneHint: `${contact.phone.slice(0, 3)}…${contact.phone.slice(-3)}`,
      });
    });

    await this.otp.alert(
      contact.phone,
      `Gather SOS: ${contact.name}, your contact needs help${input.activityId ? ' at a meetup' : ''}. ${input.note ?? ''} Call them or emergency services.`,
    );

    return {
      id,
      alertedContact: contact.name,
      message:
        'Your trusted contact has been alerted. Stay in a public place if you can. Chat history stays in-app as evidence.',
      createdAt: new Date().toISOString(),
    };
  }
}

const reportSchema = z.object({
  subjectType: z.enum(['user', 'activity', 'message', 'conversation']),
  subjectId: z.string().min(1).max(64),
  reason: z.enum([
    'fake',
    'harassment',
    'unsafe',
    'inappropriate',
    'spam',
    'other',
  ]),
  details: z.string().max(1000).optional(),
});
type ReportInput = z.infer<typeof reportSchema>;

const trustedSchema = z
  .object({
    name: z.string().trim().min(2).max(40),
    phone: z.string().min(8).max(20),
  })
  .strict();

const shareSchema = z.object({ activityId: z.string().uuid() }).strict();

const sosSchema = z
  .object({
    activityId: z.string().uuid().optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    note: z.string().trim().max(280).optional(),
  })
  .strict();

@Controller()
class SafetyController {
  private readonly reportLimit = new RateLimiter(20, 60 * 60_000);
  private readonly sosLimit = new RateLimiter(5, 60 * 60_000);

  constructor(@Inject(SafetyService) private readonly safety: SafetyService) {}

  @Get('blocks')
  async list(@CurrentUser() me: AuthUser) {
    return { userIds: await this.safety.blockedByMe(me.id) };
  }

  @Post('blocks/:userId')
  @HttpCode(204)
  async block(
    @CurrentUser() me: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    await this.safety.block(me.id, userId);
  }

  @Delete('blocks/:userId')
  @HttpCode(204)
  async unblock(
    @CurrentUser() me: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    await this.safety.unblock(me.id, userId);
  }

  /** Reports are confidential: the reported person is never told who reported them. */
  @Post('reports')
  @HttpCode(201)
  async report(
    @CurrentUser() me: AuthUser,
    @Body(new Zod(reportSchema)) body: ReportInput,
  ) {
    this.reportLimit.consume(me.id);
    return this.safety.report(me.id, body);
  }

  @Get('me/trusted-contact')
  trusted(@CurrentUser() me: AuthUser) {
    return this.safety.getTrustedContact(me.id);
  }

  @Put('me/trusted-contact')
  setTrusted(
    @CurrentUser() me: AuthUser,
    @Body(new Zod(trustedSchema)) body: z.infer<typeof trustedSchema>,
  ) {
    return this.safety.setTrustedContact(me.id, body);
  }

  @Delete('me/trusted-contact')
  @HttpCode(204)
  async clearTrusted(@CurrentUser() me: AuthUser) {
    await this.safety.clearTrustedContact(me.id);
  }

  @Post('me/plan-share')
  @HttpCode(201)
  share(
    @CurrentUser() me: AuthUser,
    @Body(new Zod(shareSchema)) body: z.infer<typeof shareSchema>,
  ) {
    return this.safety.sharePlan(me.id, body.activityId);
  }

  @Post('me/sos')
  @HttpCode(201)
  sos(
    @CurrentUser() me: AuthUser,
    @Body(new Zod(sosSchema)) body: z.infer<typeof sosSchema>,
  ) {
    this.sosLimit.consume(me.id, 'Too many SOS alerts. Call emergency services if you need help now.');
    return this.safety.triggerSos(me.id, body);
  }

  @Public()
  @Get('share/:token')
  publicShare(@Param('token') token: string) {
    return this.safety.publicShare(token);
  }
}

@Module({
  controllers: [SafetyController],
  providers: [SafetyService],
  exports: [SafetyService],
})
export class SafetyModule {}
