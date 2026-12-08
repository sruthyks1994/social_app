import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Inject,
  Injectable,
  Module,
  NotImplementedException,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';

import { ENV, type Env } from '../../config/env.js';
import {
  DB,
  type Database,
  type Executor,
  one,
} from '../../platform/db/database.js';
import { Zod } from '../../platform/http/zod.js';
import { newId } from '../../platform/ids.js';
import { enqueue } from '../../platform/outbox/outbox.js';
import {
  type AuthUser,
  CurrentUser,
  Public,
} from '../../platform/security/auth.guard.js';
import { CryptoService } from '../../platform/security/crypto.service.js';
import { KycProvider } from './kyc.provider.js';

/**
 * Verification stores provider verdicts only. Photo (liveness) and ID (DigiLocker via a licensed
 * KYC partner) run at HyperVerge / IDfy / Signzy — we keep provider + reference + status.
 */
@Injectable()
export class VerificationService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(CryptoService) private readonly crypto: CryptoService,
    @Inject(KycProvider) private readonly kyc: KycProvider,
  ) {}

  async recordPhone(tx: Executor, userId: string) {
    await tx.execute(
      sql`INSERT INTO verification.records (id, user_id, type, status, provider, verified_at)
          VALUES (${newId()}, ${userId}, 'phone', 'verified', 'otp', now())`,
    );
  }

  /**
   * Starts a KYC session. The `sim` provider (default outside production) marks verified
   * immediately. Real providers return a sessionUrl the app opens; a signed webhook records the verdict.
   */
  async start(userId: string, type: 'photo' | 'id') {
    const provider = this.env.VERIFICATION_PROVIDER;
    const reference = `${provider}_${type}_${this.crypto.randomToken(12)}`;

    if (provider === 'sim') {
      if (this.env.NODE_ENV === 'production')
        throw new NotImplementedException(
          'Set VERIFICATION_PROVIDER to a licensed KYC partner in production.',
        );
      await this.db.transaction(async (tx) => {
        await tx.execute(
          sql`INSERT INTO verification.records (id, user_id, type, status, provider, provider_reference, verified_at)
              VALUES (${newId()}, ${userId}, ${type}, 'verified', 'dev-simulator', ${reference}, now())`,
        );
        await enqueue(tx, 'verification.completed', { userId, type });
      });
      return { type, status: 'verified' as const, provider: 'sim' as const };
    }

    const session = await this.kyc.startSession({ userId, type, reference });

    await this.db.execute(
      sql`INSERT INTO verification.records (id, user_id, type, status, provider, provider_reference)
          VALUES (${newId()}, ${userId}, ${type}, 'pending', ${session.provider}, ${session.providerReference})`,
    );

    return {
      type,
      status: 'pending' as const,
      provider: session.provider,
      sessionUrl: session.sessionUrl,
      providerReference: session.providerReference,
    };
  }

  /** Signed webhook from the KYC partner. Aadhaar / document payloads are never stored. */
  async completeFromWebhook(
    input: {
      providerReference: string;
      status: 'verified' | 'failed';
      type: 'photo' | 'id';
    },
    secret: string | undefined,
  ) {
    if (
      !this.env.VERIFICATION_WEBHOOK_SECRET ||
      secret !== this.env.VERIFICATION_WEBHOOK_SECRET
    ) {
      throw new UnauthorizedException('Invalid verification webhook secret.');
    }
    const row = await one<{ id: string; userId: string; status: string }>(
      this.db,
      sql`SELECT id, user_id AS "userId", status FROM verification.records
          WHERE provider_reference = ${input.providerReference} AND type = ${input.type}
          ORDER BY created_at DESC LIMIT 1`,
    );
    if (!row) throw new UnauthorizedException('Unknown verification session.');
    if (row.status === 'verified') return { status: 'verified' as const };

    await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`UPDATE verification.records SET status = ${input.status},
            verified_at = CASE WHEN ${input.status} = 'verified' THEN now() ELSE verified_at END
            WHERE id = ${row.id}`,
      );
      if (input.status === 'verified') {
        await enqueue(tx, 'verification.completed', {
          userId: row.userId,
          type: input.type,
        });
      }
    });
    return { status: input.status };
  }
}

const startSchema = z.object({ type: z.enum(['photo', 'id']) }).strict();
const webhookSchema = z
  .object({
    providerReference: z.string().min(8).max(120),
    status: z.enum(['verified', 'failed']),
    type: z.enum(['photo', 'id']),
  })
  .strict();

@Controller()
class VerificationController {
  constructor(
    @Inject(VerificationService)
    private readonly verification: VerificationService,
  ) {}

  @Post('me/verifications')
  @HttpCode(201)
  start(
    @CurrentUser() user: AuthUser,
    @Body(new Zod(startSchema)) body: z.infer<typeof startSchema>,
  ) {
    return this.verification.start(user.id, body.type);
  }

  @Public()
  @Post('webhooks/verification')
  @HttpCode(200)
  webhook(
    @Body(new Zod(webhookSchema)) body: z.infer<typeof webhookSchema>,
    @Headers('x-gather-webhook-secret') secret: string | undefined,
  ) {
    return this.verification.completeFromWebhook(body, secret);
  }
}

@Module({
  controllers: [VerificationController],
  providers: [VerificationService, KycProvider],
  exports: [VerificationService],
})
export class VerificationModule {}
