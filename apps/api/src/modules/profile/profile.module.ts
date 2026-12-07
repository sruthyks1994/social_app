import {
  Body,
  Controller,
  Get,
  Inject,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
} from '@nestjs/common';
import { z } from 'zod';

import { Zod } from '../../platform/http/zod.js';
import {
  type AuthUser,
  CurrentUser,
} from '../../platform/security/auth.guard.js';
import {
  LocationModule,
  LocationService,
} from '../location/location.module.js';
import { SafetyModule } from '../safety/safety.module.js';
import { AVATAR_COLORS, ProfileService } from './profile.service.js';

const thisYear = () => new Date().getFullYear();

const profileSchema = z
  .object({
    name: z.string().trim().min(2).max(30).optional(),
    bio: z.string().trim().max(160).optional(),
    interests: z
      .array(z.string().trim().min(1).max(30))
      .min(3)
      .max(10)
      .optional(),
    avatarColor: z.enum(AVATAR_COLORS).optional(),
    birthYear: z
      .number()
      .int()
      .min(1930)
      .refine(
        (y) => thisYear() - y >= 18,
        'You need to be 18 or older to use Gather.',
      )
      .optional(),
  })
  .strict();

const privacySchema = z
  .object({
    discoverable: z.boolean(),
    showAge: z.boolean(),
    showDistance: z.boolean(),
    whoCanMessage: z.enum(['everyone', 'verified', 'nobody']),
    activityHistory: z.enum(['public', 'connections', 'private']),
    showOnMap: z.boolean(),
  })
  .partial()
  .strict();

@Controller()
class ProfileController {
  constructor(
    @Inject(ProfileService) private readonly profiles: ProfileService,
    @Inject(LocationService) private readonly location: LocationService,
  ) {}

  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    void this.profiles.touch(user.id);
    const [me, vibe] = await Promise.all([
      this.profiles.me(user.id),
      this.location.myVibe(user.id),
    ]);
    return { ...me, vibe };
  }

  @Patch('me')
  update(
    @CurrentUser() user: AuthUser,
    @Body(new Zod(profileSchema)) body: z.infer<typeof profileSchema>,
  ) {
    return this.profiles.updateProfile(user.id, body);
  }

  @Patch('me/privacy')
  privacy(
    @CurrentUser() user: AuthUser,
    @Body(new Zod(privacySchema)) body: z.infer<typeof privacySchema>,
  ) {
    return this.profiles.updatePrivacy(user.id, body);
  }

  @Get('users/:id')
  user(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.profiles.publicProfile(user.id, id);
  }
}

@Module({
  imports: [SafetyModule, LocationModule],
  controllers: [ProfileController],
  providers: [ProfileService],
  exports: [ProfileService],
})
export class ProfileModule {}
