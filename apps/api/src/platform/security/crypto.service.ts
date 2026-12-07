import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

import { ENV, type Env } from '../../config/env.js';

/**
 * Field-level encryption for private identifiers (phone numbers) and blind indexes for lookups.
 * In production the data key comes from KMS (envelope encryption); here it's an env secret.
 */
@Injectable()
export class CryptoService {
  private readonly encKey: Buffer;
  private readonly indexKey: Buffer;

  constructor(@Inject(ENV) env: Env) {
    this.encKey = Buffer.from(env.FIELD_ENCRYPTION_KEY, 'base64');
    this.indexKey = Buffer.from(env.BLIND_INDEX_KEY, 'base64');
    if (this.encKey.length !== 32 || this.indexKey.length !== 32)
      throw new Error('Encryption keys must be 32 bytes (base64).');
  }

  /** AES-256-GCM. Output: v1.<iv>.<tag>.<ciphertext> (base64url). */
  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encKey, iv);
    const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return [
      'v1',
      iv.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      ct.toString('base64url'),
    ].join('.');
  }

  decrypt(token: string): string {
    const [v, iv, tag, ct] = token.split('.');
    if (v !== 'v1' || !iv || !tag || !ct)
      throw new Error('Unsupported ciphertext');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.encKey,
      Buffer.from(iv, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(ct, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  /** Deterministic keyed hash for equality lookups (unique phone, OTP challenges). */
  blindIndex(value: string): string {
    return createHmac('sha256', this.indexKey)
      .update(value)
      .digest('base64url');
  }

  /** Unkeyed hash for high-entropy secrets (refresh tokens, OTP codes are paired with attempts limits). */
  hashSecret(value: string): string {
    return createHash('sha256').update(value).digest('base64url');
  }

  safeEqual(a: string, b: string): boolean {
    const ab = Buffer.from(a);
    const bb = Buffer.from(b);
    return ab.length === bb.length && timingSafeEqual(ab, bb);
  }

  randomToken(bytes = 32): string {
    return randomBytes(bytes).toString('base64url');
  }

  otpCode(): string {
    return randomInt(0, 1_000_000).toString().padStart(6, '0');
  }
}
