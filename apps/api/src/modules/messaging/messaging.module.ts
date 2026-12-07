import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Logger,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { z } from 'zod';

import { RateLimiter } from '../../platform/http/rate-limit.js';
import { Zod } from '../../platform/http/zod.js';
import { RealtimeService } from '../../platform/realtime/realtime.service.js';
import {
  type AuthUser,
  bearer,
  CurrentUser,
} from '../../platform/security/auth.guard.js';
import { TokensService } from '../../platform/security/tokens.service.js';
import { ProfileModule } from '../profile/profile.module.js';
import { SafetyModule } from '../safety/safety.module.js';
import { MessagingService } from './messaging.service.js';

const sendSchema = z
  .object({
    clientMsgId: z.string().min(8).max(64),
    body: z.string().trim().min(1).max(2000),
  })
  .strict();
const directSchema = z.object({ userId: z.string().uuid() }).strict();
const pageSchema = z.object({
  before: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

@Controller('conversations')
class MessagingController {
  private readonly sendLimit = new RateLimiter(60, 60_000);

  constructor(
    @Inject(MessagingService) private readonly messaging: MessagingService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.messaging.list(user.id);
  }

  @Post('direct')
  @HttpCode(200)
  direct(
    @CurrentUser() user: AuthUser,
    @Body(new Zod(directSchema)) body: z.infer<typeof directSchema>,
  ) {
    return this.messaging.openDirect(user.id, body.userId);
  }

  @Get(':id/messages')
  messages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new Zod(pageSchema)) q: z.infer<typeof pageSchema>,
  ) {
    return this.messaging.messages(user.id, id, q.before, q.limit);
  }

  @Post(':id/messages')
  @HttpCode(201)
  send(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(sendSchema)) body: z.infer<typeof sendSchema>,
  ) {
    this.sendLimit.consume(user.id, "You're sending messages too fast.");
    return this.messaging.send(user.id, id, body);
  }

  @Post(':id/read')
  @HttpCode(204)
  async read(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.messaging.markRead(user.id, id);
  }
}

/**
 * Socket.IO gateway. Clients connect with `auth: { token: <accessToken> }`. Sockets are delivery
 * only — the REST API stays the source of truth and clients re-sync over REST after reconnecting.
 */
@WebSocketGateway({ cors: { origin: true, credentials: true } })
class RealtimeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly log = new Logger('Gateway');
  private readonly typingLimit = new RateLimiter(30, 10_000);

  constructor(
    @Inject(TokensService) private readonly tokens: TokensService,
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
    @Inject(MessagingService) private readonly messaging: MessagingService,
  ) {}

  afterInit(server: Server) {
    this.realtime.attach(server);
  }

  async handleConnection(client: Socket) {
    const token =
      (client.handshake.auth?.token as string | undefined) ??
      bearer(client.handshake.headers.authorization);
    try {
      const claims = await this.tokens.verifyAccess(token ?? '');
      client.data.userId = claims.sub;
      await client.join(`user:${claims.sub}`);
      this.realtime.connected(claims.sub);
      client.emit('ready', { userId: claims.sub });
    } catch {
      client.emit('error', { error: 'unauthorized' });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    if (client.data.userId)
      this.realtime.disconnected(client.data.userId as string);
  }

  @SubscribeMessage('typing')
  async typing(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { conversationId?: string },
  ) {
    const userId = client.data.userId as string | undefined;
    if (!userId || typeof body?.conversationId !== 'string') return;
    try {
      this.typingLimit.consume(userId);
      const conv = await this.messaging.assertMember(
        userId,
        body.conversationId,
      );
      this.realtime.emitToUsers(
        conv.memberIds.filter((id) => id !== userId),
        'typing',
        { conversationId: body.conversationId, userId },
      );
    } catch (err) {
      this.log.debug(
        `typing ignored: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}

@Module({
  imports: [SafetyModule, ProfileModule],
  controllers: [MessagingController],
  providers: [MessagingService, RealtimeGateway],
  exports: [MessagingService],
})
export class MessagingModule {}
