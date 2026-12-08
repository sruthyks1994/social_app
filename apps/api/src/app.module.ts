import {
  Controller,
  Get,
  Inject,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { ActivityModule } from './modules/activity/activity.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { AppConfigModule } from './modules/app-config/app-config.module.js';
import { DiscoveryModule } from './modules/discovery/discovery.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { LocationModule } from './modules/location/location.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { MessagingModule } from './modules/messaging/messaging.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { ProfileModule } from './modules/profile/profile.module.js';
import { SafetyModule } from './modules/safety/safety.module.js';
import { VerificationModule } from './modules/verification/verification.module.js';
import { DB, type Database } from './platform/db/database.js';
import { PlatformModule } from './platform/platform.module.js';
import { Public } from './platform/security/auth.guard.js';

@Controller('health')
class HealthController {
  constructor(@Inject(DB) private readonly db: Database) {}

  @Public()
  @Get()
  async health() {
    await this.db.execute(sql`SELECT 1`);
    return { status: 'ok', db: this.db.kind };
  }
}

/** Closes the connection pool / embedded database cleanly on shutdown. */
class DbLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DB) private readonly db: Database) {}
  async onApplicationShutdown() {
    await this.db.close();
  }
}

@Module({
  imports: [
    PlatformModule,
    SafetyModule,
    ProfileModule,
    VerificationModule,
    IdentityModule,
    LocationModule,
    MessagingModule,
    NotificationsModule,
    ActivityModule,
    DiscoveryModule,
    MediaModule,
    AdminModule,
    AppConfigModule,
  ],
  controllers: [HealthController],
  providers: [DbLifecycle],
})
export class AppModule {}
