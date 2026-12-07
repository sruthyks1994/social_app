import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap.js';
import { loadEnv } from './config/env.js';

/**
 * One image, several roles (architecture plan §4):
 *   ROLE=api    — REST + WebSockets, stateless, scale on CPU/requests
 *   ROLE=worker — outbox relay only (no HTTP), scale on queue depth
 *   ROLE=all    — everything in one process (local development)
 */
async function bootstrap() {
  // `node dist/main --worker` works the same on Windows, macOS and Linux.
  if (process.argv.includes('--worker')) process.env.ROLE = 'worker';
  const env = loadEnv();
  const log = new Logger('Bootstrap');

  if (env.ROLE === 'worker') {
    const ctx = await NestFactory.createApplicationContext(AppModule);
    ctx.enableShutdownHooks();
    log.log('Worker started (outbox relay)');
    return;
  }

  const app = await NestFactory.create(AppModule);
  await configureApp(app);
  await app.listen(env.PORT);
  log.log(
    `Gather API (${env.ROLE}) on http://localhost:${env.PORT}  db=${env.DATABASE_URL.split('://')[0]}`,
  );
}

await bootstrap();
