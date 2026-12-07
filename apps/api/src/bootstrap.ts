import { type INestApplication, Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';
import type { ServerOptions } from 'socket.io';

import { loadEnv } from './config/env.js';

/** Socket.IO across instances: every API node publishes/subscribes through Redis. */
class RedisIoAdapter extends IoAdapter {
  private adapter?: ReturnType<typeof createAdapter>;

  async connect(url: string) {
    const pub = createClient({ url });
    const sub = pub.duplicate();
    await Promise.all([pub.connect(), sub.connect()]);
    this.adapter = createAdapter(pub, sub);
  }

  override createIOServer(port: number, options?: ServerOptions) {
    const server = super.createIOServer(port, options);
    if (this.adapter) server.adapter(this.adapter);
    return server;
  }
}

/** Shared by main.ts and the e2e tests so both run the exact same HTTP setup. */
export async function configureApp(app: INestApplication) {
  const env = loadEnv();
  app.setGlobalPrefix('v1', { exclude: ['health'] });
  app.enableCors({
    origin:
      env.CORS_ORIGINS === '*'
        ? true
        : env.CORS_ORIGINS.split(',').map((s) => s.trim()),
    credentials: true,
  });
  app.enableShutdownHooks();
  if (env.REDIS_URL) {
    const adapter = new RedisIoAdapter(app);
    await adapter.connect(env.REDIS_URL);
    app.useWebSocketAdapter(adapter);
    new Logger('Bootstrap').log('Socket.IO using the Redis adapter');
  }
  return app;
}
