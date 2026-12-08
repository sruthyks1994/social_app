import { Controller, Get, Inject, Module } from '@nestjs/common';

import { ENV, type Env } from '../../config/env.js';
import { Public } from '../../platform/security/auth.guard.js';

@Controller()
class AppConfigController {
  constructor(@Inject(ENV) private readonly env: Env) {}

  /** Mobile force-upgrade + feature flags. Public, cached lightly by clients. */
  @Public()
  @Get('app-config')
  config() {
    return {
      minSupportedVersion: this.env.MIN_SUPPORTED_VERSION,
      latestVersion: this.env.LATEST_VERSION,
      forceUpgradeMessage: this.env.FORCE_UPGRADE_MESSAGE,
      mapProvider: this.env.MAP_PROVIDER,
      otpChannelDefault:
        this.env.OTP_PROVIDER === 'console' ? 'sms' : this.env.OTP_PROVIDER,
      features: {
        photos: true,
        push: Boolean(this.env.EXPO_ACCESS_TOKEN) || this.env.NODE_ENV !== 'production',
        kyc: this.env.VERIFICATION_PROVIDER !== 'sim' || this.env.NODE_ENV !== 'production',
        instantHangout: true,
        sos: true,
      },
    };
  }
}

@Module({ controllers: [AppConfigController] })
export class AppConfigModule {}
