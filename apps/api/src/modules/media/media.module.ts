import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  PayloadTooLargeException,
  Post,
  StreamableFile,
  type OnModuleInit,
} from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { z } from 'zod';

import { ENV, type Env } from '../../config/env.js';
import { DB, type Database, one } from '../../platform/db/database.js';
import { Zod } from '../../platform/http/zod.js';
import { newId } from '../../platform/ids.js';
import {
  enqueue,
  OutboxBus,
  type HandlerContext,
} from '../../platform/outbox/outbox.js';
import {
  type AuthUser,
  CurrentUser,
  Public,
} from '../../platform/security/auth.guard.js';

const MAX_BYTES = 2_500_000;

const uploadSchema = z
  .object({
    contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    /** Raw image bytes as base64 (no data: URL prefix). */
    dataBase64: z.string().min(32).max(4_000_000),
  })
  .strict();

@Injectable()
export class MediaService implements OnModuleInit {
  private readonly root: string;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(OutboxBus) private readonly bus: OutboxBus,
  ) {
    this.root = resolve(this.env.MEDIA_LOCAL_DIR);
  }

  onModuleInit() {
    this.bus.on('media.uploaded', async (e, ctx) => {
      await this.processUploaded(e.photoId, e.userId, ctx);
    });
  }

  async uploadPrimary(userId: string, contentType: string, dataBase64: string) {
    let bytes: Buffer;
    try {
      bytes = Buffer.from(dataBase64, 'base64');
    } catch {
      throw new BadRequestException('Invalid image payload.');
    }
    if (bytes.length < 64) throw new BadRequestException('Image too small.');
    if (bytes.length > MAX_BYTES) {
      throw new PayloadTooLargeException('Keep photos under about 2 MB.');
    }
    if (!looksLikeImage(bytes, contentType)) {
      throw new BadRequestException('File does not look like a supported image.');
    }

    const photoId = newId();
    const key = `profiles/${userId}/${photoId}.${extFor(contentType)}`;
    const scrubbed = stripSimpleExif(bytes, contentType);

    if (this.env.MEDIA_STORAGE === 's3') {
      await this.putS3(key, scrubbed, contentType);
    } else {
      const path = join(this.root, key);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, scrubbed);
    }

    const publicUrl = this.publicUrlFor(key);

    await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`UPDATE profile.photos SET is_primary = false WHERE user_id = ${userId}`,
      );
      await tx.execute(sql`
        INSERT INTO profile.photos (id, user_id, storage_key, content_type, byte_size, moderation_status, is_primary)
        VALUES (${photoId}, ${userId}, ${key}, ${contentType}, ${scrubbed.length}, 'pending', true)`);
      await tx.execute(sql`
        UPDATE profile.profiles SET photo_url = ${publicUrl}, updated_at = now() WHERE user_id = ${userId}`);
      await enqueue(tx, 'media.uploaded', { photoId, userId, storageKey: key });
    });

    return {
      id: photoId,
      photoUrl: publicUrl,
      moderationStatus: 'pending' as const,
    };
  }

  async readLocal(key: string): Promise<{ bytes: Buffer; contentType: string }> {
    const safe = key.replace(/\.\./g, '');
    const row = await one<{ contentType: string; status: string }>(
      this.db,
      sql`SELECT content_type AS "contentType", moderation_status AS status
          FROM profile.photos WHERE storage_key = ${safe} LIMIT 1`,
    );
    if (!row || row.status === 'rejected') throw new NotFoundException();
    if (this.env.MEDIA_STORAGE === 's3') {
      throw new NotFoundException('Use the CDN URL for this object.');
    }
    const path = join(this.root, safe);
    if (!existsSync(path)) throw new NotFoundException();
    return { bytes: readFileSync(path), contentType: row.contentType };
  }

  private async processUploaded(
    photoId: string,
    userId: string,
    ctx: HandlerContext,
  ) {
    const status =
      this.env.NODE_ENV === 'production' && this.env.MEDIA_REQUIRE_MODERATION
        ? 'pending'
        : 'approved';
    await ctx.tx.execute(sql`
      UPDATE profile.photos
      SET moderation_status = ${status}, processed_at = now()
      WHERE id = ${photoId} AND user_id = ${userId}`);
  }

  private publicUrlFor(key: string) {
    if (this.env.MEDIA_STORAGE === 's3' && this.env.MEDIA_PUBLIC_BASE_URL) {
      return `${this.env.MEDIA_PUBLIC_BASE_URL.replace(/\/$/, '')}/${key}`;
    }
    const base = this.env.PUBLIC_API_URL.replace(/\/$/, '');
    return `${base}/v1/media/${key.split('/').map(encodeURIComponent).join('/')}`;
  }

  private async putS3(key: string, body: Buffer, contentType: string) {
    const bucket = this.env.S3_BUCKET;
    const region = this.env.S3_REGION;
    const accessKey = this.env.S3_ACCESS_KEY_ID;
    const secret = this.env.S3_SECRET_ACCESS_KEY;
    if (!bucket || !region || !accessKey || !secret) {
      throw new Error(
        'S3 media storage requires S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY.',
      );
    }
    const host = this.env.S3_ENDPOINT
      ? new URL(this.env.S3_ENDPOINT).host
      : `${bucket}.s3.${region}.amazonaws.com`;
    const path = this.env.S3_ENDPOINT ? `/${bucket}/${key}` : `/${key}`;
    const url = this.env.S3_ENDPOINT
      ? `${this.env.S3_ENDPOINT.replace(/\/$/, '')}/${bucket}/${key}`
      : `https://${host}/${key}`;
    const amzDate = new Date()
      .toISOString()
      .replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = createHash('sha256').update(body).digest('hex');
    const canonicalHeaders = `content-type:${contentType}\nhost:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';
    const canonicalRequest = [
      'PUT',
      path,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');
    const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      createHash('sha256').update(canonicalRequest).digest('hex'),
    ].join('\n');
    const signingKey = awsSigningKey(secret, dateStamp, region, 's3');
    const signature = createHmac('sha256', signingKey)
      .update(stringToSign)
      .digest('hex');
    const authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: authorization,
        'Content-Type': contentType,
        'X-Amz-Content-Sha256': payloadHash,
        'X-Amz-Date': amzDate,
        Host: host,
      },
      body: new Uint8Array(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`S3 upload failed (${res.status}): ${text.slice(0, 200)}`);
    }
  }
}

@Controller()
class MediaController {
  constructor(@Inject(MediaService) private readonly media: MediaService) {}

  @Post('me/photos')
  @HttpCode(201)
  upload(
    @CurrentUser() user: AuthUser,
    @Body(new Zod(uploadSchema)) body: z.infer<typeof uploadSchema>,
  ) {
    return this.media.uploadPrimary(user.id, body.contentType, body.dataBase64);
  }

  @Public()
  @Get('media/:folder/:userId/:file')
  @Header('Cache-Control', 'public, max-age=86400')
  async serve(
    @Param('folder') folder: string,
    @Param('userId') userId: string,
    @Param('file') file: string,
  ) {
    const key = `${folder}/${userId}/${file}`;
    const { bytes, contentType } = await this.media.readLocal(key);
    return new StreamableFile(bytes, { type: contentType });
  }
}

@Module({
  controllers: [MediaController],
  providers: [MediaService],
  exports: [MediaService],
})
export class MediaModule {}

function extFor(contentType: string) {
  if (contentType === 'image/png') return 'png';
  if (contentType === 'image/webp') return 'webp';
  return 'jpg';
}

function looksLikeImage(buf: Buffer, contentType: string) {
  if (contentType === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8;
  if (contentType === 'image/png')
    return (
      buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
    );
  if (contentType === 'image/webp')
    return (
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    );
  return false;
}

/** Strip APP1/EXIF from JPEG; PNG/WebP returned unchanged. */
function stripSimpleExif(buf: Buffer, contentType: string): Buffer {
  if (contentType !== 'image/jpeg') return buf;
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return buf;
  const out: number[] = [0xff, 0xd8];
  let i = 2;
  while (i < buf.length - 1) {
    if (buf[i] !== 0xff) {
      out.push(...buf.subarray(i));
      break;
    }
    const marker = buf[i + 1]!;
    if (marker === 0xda) {
      out.push(...buf.subarray(i));
      break;
    }
    if (marker === 0xd9) {
      out.push(0xff, 0xd9);
      break;
    }
    const len = (buf[i + 2]! << 8) | buf[i + 3]!;
    if (marker === 0xe1) {
      i += 2 + len;
      continue;
    }
    out.push(...buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  return Buffer.from(out);
}

function awsSigningKey(
  secret: string,
  date: string,
  region: string,
  service: string,
) {
  const kDate = createHmac('sha256', `AWS4${secret}`).update(date).digest();
  const kRegion = createHmac('sha256', kDate).update(region).digest();
  const kService = createHmac('sha256', kRegion).update(service).digest();
  return createHmac('sha256', kService).update('aws4_request').digest();
}
