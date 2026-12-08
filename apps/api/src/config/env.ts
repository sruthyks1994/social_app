import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  /** `api` serves HTTP + WebSockets, `worker` relays the outbox, `all` does both (local dev). */
  ROLE: z.enum(['all', 'api', 'worker']).default('all'),
  /**
   * `postgres://…` for a real PostgreSQL + PostGIS server.
   * `pglite://<dir>` or `pglite://memory` runs an embedded PostgreSQL + PostGIS (local dev / tests only).
   */
  DATABASE_URL: z.string().default('pglite://./.data/pglite'),
  DB_POOL_MAX: z.coerce.number().int().positive().default(10),
  REDIS_URL: z.string().optional(),
  CORS_ORIGINS: z.string().default('*'),
  /** PEM-encoded ES256 key pair for access tokens. Generated automatically outside production. */
  JWT_PRIVATE_KEY: z.string().optional(),
  JWT_PUBLIC_KEY: z.string().optional(),
  ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().default(60),
  /** base64, 32 bytes. AES-256-GCM key for phone numbers (in production this comes from KMS). */
  FIELD_ENCRYPTION_KEY: z.string().optional(),
  /** base64, 32 bytes. Key for HMAC blind indexes (lookup without decrypting). */
  BLIND_INDEX_KEY: z.string().optional(),
  /**
   * `console` logs the code (local). `whatsapp` / `sms` / `twilio` use TRAI DLT templates
   * via Twilio when credentials are set; otherwise non-production falls back to console.
   */
  OTP_PROVIDER: z
    .enum(['console', 'whatsapp', 'sms', 'twilio'])
    .default('console'),
  OTP_DLT_ENTITY_ID: z.string().default('GATHER_DLT_ENTITY'),
  OTP_DLT_SMS_TEMPLATE_ID: z.string().default('GATHER_OTP_SMS'),
  OTP_DLT_WHATSAPP_TEMPLATE_ID: z.string().default('GATHER_OTP_WA'),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_FROM_SMS: z.string().optional(),
  TWILIO_WHATSAPP_FROM: z.string().optional(),
  /** KYC partner. `sim` auto-verifies outside production; real providers return a session URL. */
  VERIFICATION_PROVIDER: z
    .enum(['sim', 'hyperverge', 'idfy', 'signzy'])
    .default('sim'),
  VERIFICATION_WEBHOOK_SECRET: z.string().optional(),
  /** Development only: every OTP is this code. Ignored in production. */
  DEV_FIXED_OTP: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  OUTBOX_POLL_MS: z.coerce.number().int().default(400),
  /** OTP requests allowed per IP per hour (anti-enumeration / SMS pumping). */
  OTP_IP_LIMIT_PER_HOUR: z.coerce.number().int().positive().default(20),
  /** Expo / FCM push — when unset, push is logged only outside production. */
  EXPO_ACCESS_TOKEN: z.string().optional(),
  MAP_PROVIDER: z.enum(['osm', 'mappls', 'google']).default('osm'),
  /** Public base URL of this API (used in photo URLs + KYC callbacks). */
  PUBLIC_API_URL: z.string().default('http://localhost:3000'),
  MEDIA_STORAGE: z.enum(['local', 's3']).default('local'),
  MEDIA_LOCAL_DIR: z.string().default('./.data/media'),
  MEDIA_PUBLIC_BASE_URL: z.string().optional(),
  MEDIA_REQUIRE_MODERATION: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('ap-south-1'),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  HYPERVERGE_APP_ID: z.string().optional(),
  HYPERVERGE_APP_KEY: z.string().optional(),
  HYPERVERGE_BASE_URL: z.string().default('https://ind.idv.hyperverge.co'),
  HYPERVERGE_PHOTO_WORKFLOW_ID: z.string().optional(),
  HYPERVERGE_ID_WORKFLOW_ID: z.string().optional(),
  IDFY_ACCOUNT_ID: z.string().optional(),
  IDFY_API_KEY: z.string().optional(),
  IDFY_BASE_URL: z.string().default('https://api.kyc.idfy.com'),
  IDFY_PHOTO_PROFILE_ID: z.string().optional(),
  IDFY_ID_PROFILE_ID: z.string().optional(),
  SIGNZY_USERNAME: z.string().optional(),
  SIGNZY_PASSWORD: z.string().optional(),
  SIGNZY_BASE_URL: z.string().default('https://api.signzy.app'),
  MIN_SUPPORTED_VERSION: z.string().default('1.0.0'),
  LATEST_VERSION: z.string().default('1.0.0'),
  FORCE_UPGRADE_MESSAGE: z
    .string()
    .default('Please update Gather to continue. This version is no longer supported.'),
  ADMIN_API_KEY: z.string().optional(),
  JOB_POLL_MS: z.coerce.number().int().positive().default(60_000),
});

export type Env = z.infer<typeof schema> & {
  JWT_PRIVATE_KEY: string;
  JWT_PUBLIC_KEY: string;
  FIELD_ENCRYPTION_KEY: string;
  BLIND_INDEX_KEY: string;
};

type DevSecrets = Pick<
  Env,
  | 'JWT_PRIVATE_KEY'
  | 'JWT_PUBLIC_KEY'
  | 'FIELD_ENCRYPTION_KEY'
  | 'BLIND_INDEX_KEY'
>;

function devSecrets(file: string | null): DevSecrets {
  if (file && existsSync(file))
    return JSON.parse(readFileSync(file, 'utf8')) as DevSecrets;
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const secrets: DevSecrets = {
    JWT_PRIVATE_KEY: privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString(),
    JWT_PUBLIC_KEY: publicKey
      .export({ type: 'spki', format: 'pem' })
      .toString(),
    FIELD_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    BLIND_INDEX_KEY: randomBytes(32).toString('base64'),
  };
  if (file) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  }
  return secrets;
}

let cached: Env | undefined;

export function loadEnv(
  overrides: Record<string, string | undefined> = {},
): Env {
  if (cached && Object.keys(overrides).length === 0) return cached;
  const parsed = schema.parse({ ...process.env, ...overrides });
  const missing = (
    [
      'JWT_PRIVATE_KEY',
      'JWT_PUBLIC_KEY',
      'FIELD_ENCRYPTION_KEY',
      'BLIND_INDEX_KEY',
    ] as const
  ).filter((k) => !parsed[k]);

  let secrets: Partial<DevSecrets> = {};
  if (missing.length) {
    if (parsed.NODE_ENV === 'production')
      throw new Error(`Missing required secrets: ${missing.join(', ')}`);
    // Dev/test: generate once and keep them next to the local database so tokens survive restarts.
    secrets = devSecrets(
      parsed.NODE_ENV === 'test' ? null : resolve('.data/dev-secrets.json'),
    );
  }
  const env = {
    ...secrets,
    ...Object.fromEntries(
      Object.entries(parsed).filter(([, v]) => v !== undefined),
    ),
  } as Env;
  if (
    env.NODE_ENV === 'production' &&
    env.DATABASE_URL.startsWith('pglite://')
  ) {
    throw new Error(
      'pglite:// is for local development only. Set DATABASE_URL to a PostgreSQL server.',
    );
  }
  if (Object.keys(overrides).length === 0) cached = env;
  return env;
}

export const ENV = Symbol('ENV');
