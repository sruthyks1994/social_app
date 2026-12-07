import { Inject, Injectable } from '@nestjs/common';
import {
  importPKCS8,
  importSPKI,
  jwtVerify,
  SignJWT,
  type CryptoKey,
} from 'jose';

import { ENV, type Env } from '../../config/env.js';

export type AccessClaims = { sub: string; sid: string };

const ISSUER = 'gather-api';
const AUDIENCE = 'gather-app';

/** Short-lived ES256 access tokens, verified locally on every request (no DB hit). */
@Injectable()
export class TokensService {
  private keys?: Promise<{ priv: CryptoKey; pub: CryptoKey }>;

  constructor(@Inject(ENV) private readonly env: Env) {}

  private load() {
    this.keys ??= Promise.all([
      importPKCS8(this.env.JWT_PRIVATE_KEY, 'ES256'),
      importSPKI(this.env.JWT_PUBLIC_KEY, 'ES256'),
    ]).then(([priv, pub]) => ({ priv, pub }));
    return this.keys;
  }

  async signAccess(claims: AccessClaims): Promise<string> {
    const { priv } = await this.load();
    return new SignJWT({ sid: claims.sid })
      .setProtectedHeader({ alg: 'ES256' })
      .setSubject(claims.sub)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${this.env.ACCESS_TOKEN_TTL_SEC}s`)
      .sign(priv);
  }

  async verifyAccess(token: string): Promise<AccessClaims> {
    const { pub } = await this.load();
    const { payload } = await jwtVerify(token, pub, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['ES256'],
    });
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string')
      throw new Error('Malformed token');
    return { sub: payload.sub, sid: payload.sid };
  }
}
