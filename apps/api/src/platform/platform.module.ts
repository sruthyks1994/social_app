import { Global, Logger, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';

import { ENV, type Env, loadEnv } from '../config/env.js';
import { createDatabase, DB } from './db/database.js';
import { migrate } from './db/migrate.js';
import { ErrorFilter } from './http/zod.js';
import { OtpProvider } from './otp/otp.provider.js';
import { OutboxBus, OutboxRelay } from './outbox/outbox.js';
import { RealtimeService } from './realtime/realtime.service.js';
import { AuthGuard } from './security/auth.guard.js';
import { CryptoService } from './security/crypto.service.js';
import { TokensService } from './security/tokens.service.js';

/** Cross-cutting infrastructure shared by every domain module (the "shared kernel"). */
@Global()
@Module({
  providers: [
    { provide: ENV, useFactory: () => loadEnv() },
    {
      provide: DB,
      inject: [ENV],
      useFactory: async (env: Env) => {
        const db = await createDatabase(env.DATABASE_URL, env.DB_POOL_MAX);
        // Local/embedded databases migrate themselves on boot; real servers migrate as a deploy step.
        if (db.kind === 'pglite')
          await migrate(db, undefined, (m) => new Logger('Migrate').log(m));
        return db;
      },
    },
    CryptoService,
    TokensService,
    OtpProvider,
    OutboxBus,
    OutboxRelay,
    RealtimeService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: ErrorFilter },
  ],
  exports: [
    ENV,
    DB,
    CryptoService,
    TokensService,
    OtpProvider,
    OutboxBus,
    OutboxRelay,
    RealtimeService,
  ],
})
export class PlatformModule {}
