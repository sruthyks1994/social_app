import {
  Body,
  Controller,
  Get,
  Inject,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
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
import { PlacesService } from '../location/places.service.js';
import { SafetyModule } from '../safety/safety.module.js';
import { InterestsService } from './interests.service.js';
import { AVATAR_COLORS, ProfileService } from './profile.service.js';

const thisYear = () => new Date().getFullYear();

const profileSchema = z
  .object({
    name: z.string().trim().min(2).max(30).optional(),
    bio: z.string().trim().max(160).optional(),
    interests: z
      .array(z.string().trim().min(1).max(40))
      .min(3)
      .max(10)
      .optional(),
    interestIds: z.array(z.string().uuid()).min(1).max(20).optional(),
    placeIds: z.array(z.string().uuid()).max(20).optional(),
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

const interestSearchSchema = z.object({
  q: z.string().trim().max(40).default(''),
  parentId: z.string().uuid().optional(),
});

const createInterestSchema = z
  .object({
    name: z.string().trim().min(1).max(40),
    parentId: z.string().uuid().optional(),
    kind: z.enum(['parent', 'sub']).optional(),
  })
  .strict();

@Controller()
class ProfileController {
  constructor(
    @Inject(ProfileService) private readonly profiles: ProfileService,
    @Inject(LocationService) private readonly location: LocationService,
    @Inject(InterestsService) private readonly interests: InterestsService,
    @Inject(PlacesService) private readonly places: PlacesService,
  ) {}

  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    void this.profiles.touch(user.id);
    const [me, vibe, interestMap, placeMap] = await Promise.all([
      this.profiles.me(user.id),
      this.location.myVibe(user.id),
      this.interests.forUsers([user.id]),
      this.places.forUsers([user.id]),
    ]);
    const myInterests = interestMap.get(user.id) ?? [];
    const myPlaces = placeMap.get(user.id) ?? [];
    return {
      ...me,
      vibe,
      interestIds: myInterests.map((i) => i.id),
      interestTags: myInterests,
      placeIds: myPlaces.map((p) => p.id),
      places: myPlaces,
    };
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

  @Get('interests/tree')
  tree() {
    return this.interests.tree();
  }

  @Get('interests')
  search(@Query(new Zod(interestSearchSchema)) q: z.infer<typeof interestSearchSchema>) {
    return this.interests.search(q.q, q.parentId);
  }

  @Post('interests')
  create(
    @CurrentUser() user: AuthUser,
    @Body(new Zod(createInterestSchema)) body: z.infer<typeof createInterestSchema>,
  ) {
    return this.interests.createOrResolve(
      {
        name: body.name,
        parentId: body.parentId,
        kind: body.kind ?? (body.parentId ? 'sub' : 'parent'),
      },
      user.id,
    );
  }
}

@Module({
  imports: [SafetyModule, LocationModule],
  controllers: [ProfileController],
  providers: [ProfileService, InterestsService],
  exports: [ProfileService, InterestsService],
})
export class ProfileModule {}
