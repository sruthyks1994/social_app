import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';

import { RateLimiter } from '../../platform/http/rate-limit.js';
import { Zod } from '../../platform/http/zod.js';
import {
  type AuthUser,
  CurrentUser,
} from '../../platform/security/auth.guard.js';
import { LocationModule } from '../location/location.module.js';
import { MessagingModule } from '../messaging/messaging.module.js';
import { ProfileModule } from '../profile/profile.module.js';
import { SafetyModule } from '../safety/safety.module.js';
import { ActivityService, CATEGORIES } from './activity.service.js';

const bool = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional();

const feedSchema = z.object({
  radiusKm: z.coerce.number().min(1).max(25).default(10),
  category: z.enum(CATEGORIES).optional(),
  q: z.string().trim().max(60).optional(),
  when: z.enum(['any', 'today', 'weekend', 'week']).optional(),
  format: z.enum(['group', 'one_on_one']).optional(),
  verifiedHosts: bool,
  openOnly: bool,
});

const createSchema = z
  .object({
    title: z.string().trim().min(4).max(60),
    description: z.string().trim().max(500).default(''),
    categoryId: z.enum(CATEGORIES),
    format: z.enum(['group', 'one_on_one']),
    startsAt: z.string().datetime({ offset: true }),
    durationMins: z.number().int().min(15).max(1440),
    area: z.string().trim().min(2).max(40),
    venue: z.string().trim().min(3).max(80),
    capacity: z.number().int().min(2).max(30),
    joinPolicy: z.enum(['open', 'approval']),
    visibility: z.enum(['public', 'verified_only']),
    emoji: z.string().min(1).max(8).optional(),
  })
  .strict();

const mineSchema = z.object({
  status: z.enum(['going', 'hosting', 'requested']).default('going'),
});

const attendanceSchema = z
  .object({ attendance: z.enum(['present', 'no_show']) })
  .strict();

const instantSchema = z
  .object({
    title: z.string().trim().min(4).max(60).optional(),
    categoryId: z.enum(CATEGORIES).optional(),
    venue: z.string().trim().min(3).max(80).optional(),
    capacity: z.number().int().min(2).max(12).optional(),
    emoji: z.string().min(1).max(8).optional(),
  })
  .strict();

@Controller()
class ActivityController {
  private readonly createLimit = new RateLimiter(10, 60 * 60_000);

  constructor(
    @Inject(ActivityService) private readonly activities: ActivityService,
  ) {}

  @Get('activities')
  feed(
    @CurrentUser() user: AuthUser,
    @Query(new Zod(feedSchema)) q: z.infer<typeof feedSchema>,
  ) {
    return this.activities.feed(user.id, q);
  }

  @Get('me/activities')
  mine(
    @CurrentUser() user: AuthUser,
    @Query(new Zod(mineSchema)) q: z.infer<typeof mineSchema>,
  ) {
    return this.activities.mine(user.id, q.status);
  }

  @Post('activities')
  @HttpCode(201)
  create(
    @CurrentUser() user: AuthUser,
    @Body(new Zod(createSchema)) body: z.infer<typeof createSchema>,
  ) {
    this.createLimit.consume(
      user.id,
      "You've created a lot of plans this hour. Try again later.",
    );
    return this.activities.create(user.id, body);
  }

  @Get('activities/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.activities.get(user.id, id);
  }

  @Post('activities/:id/participation')
  @HttpCode(200)
  join(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.activities.join(user.id, id);
  }

  @Delete('activities/:id/participation')
  leave(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.activities.leave(user.id, id);
  }

  @Post('activities/:id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.activities.cancel(user.id, id);
  }

  @Get('activities/:id/requests')
  requests(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.activities.requests(user.id, id);
  }

  @Post('activities/:id/requests/:userId/approve')
  @HttpCode(200)
  approve(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.activities.decide(user.id, id, userId, 'approve');
  }

  @Post('activities/:id/requests/:userId/decline')
  @HttpCode(200)
  decline(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.activities.decide(user.id, id, userId, 'decline');
  }

  @Post('activities/:id/check-in')
  @HttpCode(200)
  checkIn(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.activities.checkIn(user.id, id);
  }

  @Post('activities/:id/attendance/:userId')
  @HttpCode(200)
  attendance(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new Zod(attendanceSchema)) body: z.infer<typeof attendanceSchema>,
  ) {
    return this.activities.markAttendance(
      user.id,
      id,
      userId,
      body.attendance,
    );
  }

  /** Turn a live map vibe into an open hangout ~45 minutes from now. */
  @Post('vibes/instant-plan')
  @HttpCode(201)
  instant(
    @CurrentUser() user: AuthUser,
    @Body(new Zod(instantSchema)) body: z.infer<typeof instantSchema>,
  ) {
    this.createLimit.consume(
      user.id,
      "You've created a lot of plans this hour. Try again later.",
    );
    return this.activities.createInstant(user.id, body);
  }
}

@Module({
  imports: [ProfileModule, SafetyModule, LocationModule, MessagingModule],
  controllers: [ActivityController],
  providers: [ActivityService],
  exports: [ActivityService],
})
export class ActivityModule {}
