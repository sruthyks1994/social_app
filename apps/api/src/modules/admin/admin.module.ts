import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';

import { ENV, type Env } from '../../config/env.js';
import { DB, type Database, one, rows } from '../../platform/db/database.js';
import { Zod } from '../../platform/http/zod.js';
import { newId } from '../../platform/ids.js';
import { Public } from '../../platform/security/auth.guard.js';

/**
 * Minimal internal moderation API. Authenticated with `x-admin-key` (not end-user JWTs).
 * Replace with SSO + audit roles before scaling the ops team.
 */
@Injectable()
export class AdminService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
  ) {}

  assertKey(key: string | undefined) {
    if (!this.env.ADMIN_API_KEY || key !== this.env.ADMIN_API_KEY) {
      throw new UnauthorizedException('Invalid admin key.');
    }
  }

  async listReports(status: 'open' | 'triaged' | 'actioned' | 'dismissed' | 'all') {
    const list = await rows<{
      id: string;
      reporterId: string;
      subjectType: string;
      subjectId: string;
      reason: string;
      details: string | null;
      status: string;
      acknowledgedAt: string | Date | null;
      resolveBy: string | Date | null;
      createdAt: string | Date;
    }>(
      this.db,
      status === 'all'
        ? sql`SELECT id, reporter_id AS "reporterId", subject_type AS "subjectType", subject_id AS "subjectId",
                     reason, details, status, acknowledged_at AS "acknowledgedAt", resolve_by AS "resolveBy",
                     created_at AS "createdAt"
              FROM safety.reports ORDER BY created_at DESC LIMIT 100`
        : sql`SELECT id, reporter_id AS "reporterId", subject_type AS "subjectType", subject_id AS "subjectId",
                     reason, details, status, acknowledged_at AS "acknowledgedAt", resolve_by AS "resolveBy",
                     created_at AS "createdAt"
              FROM safety.reports WHERE status = ${status} ORDER BY created_at DESC LIMIT 100`,
    );
    return list.map((r) => ({
      ...r,
      acknowledgedAt: r.acknowledgedAt
        ? new Date(r.acknowledgedAt).toISOString()
        : null,
      resolveBy: r.resolveBy ? new Date(r.resolveBy).toISOString() : null,
      createdAt: new Date(r.createdAt).toISOString(),
      slaBreached:
        r.status === 'open' &&
        r.resolveBy != null &&
        new Date(r.resolveBy).getTime() < Date.now(),
    }));
  }

  async act(
    reportId: string,
    action: 'acknowledge' | 'dismiss' | 'warn' | 'suspend' | 'ban' | 'content_removed',
    notes: string,
  ) {
    const report = await one<{
      id: string;
      subjectId: string;
      subjectType: string;
      status: string;
    }>(
      this.db,
      sql`SELECT id, subject_id AS "subjectId", subject_type AS "subjectType", status
          FROM safety.reports WHERE id = ${reportId}`,
    );
    if (!report) throw new UnauthorizedException('Unknown report.');

    const nextStatus =
      action === 'acknowledge'
        ? 'triaged'
        : action === 'dismiss'
          ? 'dismissed'
          : 'actioned';

    await this.db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE safety.reports SET
          status = ${nextStatus},
          acknowledged_at = coalesce(acknowledged_at, now())
        WHERE id = ${reportId}`);
      await tx.execute(sql`
        INSERT INTO safety.moderation_actions (id, report_id, target_user_id, action, notes, admin_key_hint)
        VALUES (
          ${newId()},
          ${reportId},
          ${report.subjectType === 'user' ? report.subjectId : null},
          ${action},
          ${notes},
          'admin'
        )`);
      if (
        report.subjectType === 'user' &&
        (action === 'suspend' || action === 'ban')
      ) {
        await tx.execute(sql`
          UPDATE identity.users SET status = ${action === 'ban' ? 'banned' : 'suspended'}
          WHERE id = ${report.subjectId}`);
      }
    });
    return { id: reportId, status: nextStatus, action };
  }
}

const listSchema = z.object({
  status: z
    .enum(['open', 'triaged', 'actioned', 'dismissed', 'all'])
    .default('open'),
});

const actSchema = z
  .object({
    action: z.enum([
      'acknowledge',
      'dismiss',
      'warn',
      'suspend',
      'ban',
      'content_removed',
    ]),
    notes: z.string().trim().max(500).default(''),
  })
  .strict();

@Controller('admin')
class AdminController {
  constructor(@Inject(AdminService) private readonly admin: AdminService) {}

  @Public()
  @Get('reports')
  list(
    @Headers('x-admin-key') key: string | undefined,
    @Query(new Zod(listSchema)) q: z.infer<typeof listSchema>,
  ) {
    this.admin.assertKey(key);
    return this.admin.listReports(q.status);
  }

  @Public()
  @Post('reports/:id/actions')
  @HttpCode(200)
  act(
    @Headers('x-admin-key') key: string | undefined,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(actSchema)) body: z.infer<typeof actSchema>,
  ) {
    this.admin.assertKey(key);
    return this.admin.act(id, body.action, body.notes);
  }
}

@Module({
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
