import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';

import {
  DB,
  type Database,
  type Executor,
  one,
  rows,
} from '../../platform/db/database.js';
import { newId } from '../../platform/ids.js';
import { enqueue, OutboxBus } from '../../platform/outbox/outbox.js';
import { RealtimeService } from '../../platform/realtime/realtime.service.js';
import { ProfileService, pgArray } from '../profile/profile.service.js';
import { SafetyService } from '../safety/safety.module.js';

export type MessageDto = {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: string;
  status?: 'sent' | 'read';
};

type MessageRow = {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: string | Date;
};
const toDto = (r: MessageRow): MessageDto => ({
  ...r,
  createdAt: new Date(r.createdAt).toISOString(),
});

export type ConversationDto = {
  id: string;
  type: 'direct' | 'activity';
  title: string;
  memberIds: string[];
  unread: number;
  lastMessage: MessageDto | null;
  activityId?: string;
  otherUserId?: string;
  avatarColor?: string;
  photoUrl?: string;
};

@Injectable()
export class MessagingService implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(SafetyService) private readonly safety: SafetyService,
    @Inject(ProfileService) private readonly profiles: ProfileService,
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
    @Inject(OutboxBus) private readonly bus: OutboxBus,
  ) {}

  onModuleInit() {
    // Fan-out happens after the relay commits: sockets for online members, push for the rest.
    this.bus.on('message.created', async (e, { after }) => {
      const message: MessageDto = {
        id: e.messageId,
        conversationId: e.conversationId,
        senderId: e.senderId,
        body: e.preview,
        createdAt: e.createdAt,
      };
      after(() => {
        this.realtime.emitToUsers(e.memberIds, 'message.created', message);
        for (const uid of e.memberIds)
          if (uid !== e.senderId)
            this.realtime.push(uid, 'New message', e.preview);
      });
    });
  }

  /* ------------------------------------------------------------ used by the activity module */

  async createActivityConversation(
    tx: Executor,
    activityId: string,
    title: string,
    hostId: string,
  ) {
    const id = newId();
    await tx.execute(
      sql`INSERT INTO messaging.conversations (id, type, activity_id, title) VALUES (${id}, 'activity', ${activityId}, ${title})`,
    );
    await this.addMember(tx, id, hostId);
    return id;
  }

  async addMember(tx: Executor, conversationId: string, userId: string) {
    await tx.execute(sql`
      INSERT INTO messaging.members (conversation_id, user_id) VALUES (${conversationId}, ${userId})
      ON CONFLICT (conversation_id, user_id) DO UPDATE SET left_at = NULL`);
  }

  async removeMember(tx: Executor, conversationId: string, userId: string) {
    await tx.execute(
      sql`UPDATE messaging.members SET left_at = now() WHERE conversation_id = ${conversationId} AND user_id = ${userId}`,
    );
  }

  /* ------------------------------------------------------------ conversations */

  async openDirect(viewerId: string, otherId: string) {
    if (viewerId === otherId)
      throw new ForbiddenException("You can't message yourself.");
    const other = await this.profiles.publicProfile(viewerId, otherId); // 404s when blocked either way
    const existing = await this.findDirect(viewerId, otherId);
    if (existing) return { id: existing };
    if (!other.canMessage)
      throw new ForbiddenException(
        `${other.name} only accepts messages from verified people or plan-mates.`,
      );
    const [low, high] = [viewerId, otherId].sort();
    return this.db.transaction(async (tx) => {
      const id = newId();
      await tx.execute(
        sql`INSERT INTO messaging.conversations (id, type) VALUES (${id}, 'direct')`,
      );
      const inserted = await one<{ conversationId: string }>(
        tx,
        sql`INSERT INTO messaging.direct_pairs (user_low, user_high, conversation_id) VALUES (${low}, ${high}, ${id})
            ON CONFLICT DO NOTHING RETURNING conversation_id AS "conversationId"`,
      );
      if (!inserted) {
        // Someone opened the same DM concurrently — use theirs and drop ours.
        await tx.execute(
          sql`DELETE FROM messaging.conversations WHERE id = ${id}`,
        );
        return { id: (await this.findDirect(viewerId, otherId, tx))! };
      }
      await this.addMember(tx, id, viewerId);
      await this.addMember(tx, id, otherId);
      return { id };
    });
  }

  private async findDirect(a: string, b: string, ex: Executor = this.db) {
    const [low, high] = [a, b].sort();
    const r = await one<{ id: string }>(
      ex,
      sql`SELECT conversation_id AS id FROM messaging.direct_pairs WHERE user_low = ${low} AND user_high = ${high}`,
    );
    return r?.id;
  }

  async list(viewerId: string) {
    const list = await rows<{
      id: string;
      type: 'direct' | 'activity';
      activityId: string | null;
      title: string | null;
      memberIds: string[];
      unread: number;
      last: MessageRow | null;
      createdAt: string | Date;
    }>(
      this.db,
      sql`SELECT c.id, c.type, c.activity_id AS "activityId", c.title, c.created_at AS "createdAt",
                 coalesce((SELECT array_agg(mm.user_id::text) FROM messaging.members mm WHERE mm.conversation_id = c.id AND mm.left_at IS NULL), '{}') AS "memberIds",
                 (SELECT count(*) FROM messaging.messages x WHERE x.conversation_id = c.id AND x.created_at > m.last_read_at AND x.sender_id <> ${viewerId} AND x.deleted_at IS NULL)::int AS unread,
                 (SELECT json_build_object('id', x.id, 'conversationId', x.conversation_id, 'senderId', x.sender_id, 'body', x.body, 'createdAt', x.created_at)
                    FROM messaging.messages x WHERE x.conversation_id = c.id AND x.deleted_at IS NULL ORDER BY x.created_at DESC LIMIT 1) AS last
          FROM messaging.members m JOIN messaging.conversations c ON c.id = m.conversation_id
          WHERE m.user_id = ${viewerId} AND m.left_at IS NULL
          ORDER BY coalesce(c.last_message_at, c.created_at) DESC`,
    );
    const hidden = new Set(await this.safety.hiddenFrom(viewerId));
    const others = list
      .filter((c) => c.type === 'direct')
      .flatMap((c) => c.memberIds.filter((id) => id !== viewerId));
    const people = await this.profiles.publicUsers(others, viewerId);
    return list.flatMap((c): ConversationDto[] => {
      const memberIds = c.memberIds.map(String);
      if (c.type === 'direct') {
        const otherId = memberIds.find((id) => id !== viewerId);
        if (!otherId || hidden.has(otherId)) return [];
        const other = people.get(otherId);
        if (!other) return [];
        return [
          {
            id: c.id,
            type: c.type,
            title: other.name,
            avatarColor: other.avatarColor,
            photoUrl: other.photoUrl,
            otherUserId: otherId,
            memberIds,
            unread: c.unread,
            lastMessage: c.last
              ? toDto(typeof c.last === 'string' ? JSON.parse(c.last) : c.last)
              : null,
          },
        ];
      }
      return [
        {
          id: c.id,
          type: c.type,
          title: c.title ?? 'Plan chat',
          activityId: c.activityId ?? undefined,
          memberIds,
          unread: c.unread,
          lastMessage: c.last
            ? toDto(typeof c.last === 'string' ? JSON.parse(c.last) : c.last)
            : null,
        },
      ];
    });
  }

  /* ------------------------------------------------------------ messages */

  async messages(
    viewerId: string,
    conversationId: string,
    before?: string,
    limit = 50,
  ) {
    await this.assertMember(viewerId, conversationId);
    const hidden = await this.safety.hiddenFrom(viewerId);
    const list = await rows<MessageRow>(
      this.db,
      sql`SELECT id, conversation_id AS "conversationId", sender_id AS "senderId", body, created_at AS "createdAt"
          FROM messaging.messages
          WHERE conversation_id = ${conversationId} AND deleted_at IS NULL
            AND (${before ?? null}::timestamptz IS NULL OR created_at < ${before ?? null}::timestamptz)
            AND NOT (sender_id = ANY(${pgArray(hidden)}::uuid[]))
          ORDER BY created_at DESC LIMIT ${limit}`,
    );
    const othersRead = await one<{ at: string | Date | null }>(
      this.db,
      sql`SELECT max(last_read_at) AS at FROM messaging.members WHERE conversation_id = ${conversationId} AND user_id <> ${viewerId} AND left_at IS NULL`,
    );
    const readUntil = othersRead?.at ? new Date(othersRead.at).getTime() : 0;
    const items = list.map((r) => {
      const dto = toDto(r);
      return dto.senderId === viewerId
        ? {
            ...dto,
            status: (new Date(dto.createdAt).getTime() <= readUntil
              ? 'read'
              : 'sent') as MessageDto['status'],
          }
        : dto;
    });
    return {
      items,
      nextBefore:
        items.length === limit ? items[items.length - 1]!.createdAt : null,
    };
  }

  async send(
    viewerId: string,
    conversationId: string,
    input: { clientMsgId: string; body: string },
  ): Promise<MessageDto> {
    const conv = await this.assertMember(viewerId, conversationId);
    const recipients = conv.memberIds.filter((id) => id !== viewerId);
    const hidden = new Set(await this.safety.hiddenFrom(viewerId));
    if (conv.type === 'direct' && recipients.some((id) => hidden.has(id)))
      throw new ForbiddenException("You can't message this person.");

    return this.db.transaction(async (tx) => {
      const dup = await one<MessageRow>(
        tx,
        sql`SELECT m.id, m.conversation_id AS "conversationId", m.sender_id AS "senderId", m.body, m.created_at AS "createdAt"
            FROM messaging.client_message_ids c JOIN messaging.messages m ON m.id = c.message_id
            WHERE c.sender_id = ${viewerId} AND c.client_msg_id = ${input.clientMsgId}`,
      );
      if (dup) return { ...toDto(dup), status: 'sent' as const };

      const id = newId();
      const created = await one<{ createdAt: string | Date }>(
        tx,
        sql`INSERT INTO messaging.messages (id, conversation_id, sender_id, body) VALUES (${id}, ${conversationId}, ${viewerId}, ${input.body})
            RETURNING created_at AS "createdAt"`,
      );
      await tx.execute(
        sql`INSERT INTO messaging.client_message_ids (sender_id, client_msg_id, message_id) VALUES (${viewerId}, ${input.clientMsgId}, ${id})`,
      );
      await tx.execute(
        sql`UPDATE messaging.conversations SET last_message_at = ${created!.createdAt} WHERE id = ${conversationId}`,
      );
      await tx.execute(
        sql`UPDATE messaging.members SET last_read_at = ${created!.createdAt} WHERE conversation_id = ${conversationId} AND user_id = ${viewerId}`,
      );
      const createdAt = new Date(created!.createdAt).toISOString();
      await enqueue(tx, 'message.created', {
        conversationId,
        messageId: id,
        senderId: viewerId,
        // People who blocked the sender (or were blocked by them) don't get it pushed.
        memberIds: conv.memberIds.filter(
          (m) => m === viewerId || !hidden.has(m),
        ),
        preview: input.body,
        createdAt,
      });
      return {
        id,
        conversationId,
        senderId: viewerId,
        body: input.body,
        createdAt,
        status: 'sent' as const,
      };
    });
  }

  async markRead(viewerId: string, conversationId: string) {
    const conv = await this.assertMember(viewerId, conversationId);
    await this.db.execute(
      sql`UPDATE messaging.members SET last_read_at = now() WHERE conversation_id = ${conversationId} AND user_id = ${viewerId}`,
    );
    this.realtime.emitToUsers(
      conv.memberIds.filter((id) => id !== viewerId),
      'conversation.read',
      { conversationId, userId: viewerId, readAt: new Date().toISOString() },
    );
  }

  async assertMember(userId: string, conversationId: string) {
    const conv = await one<{
      type: 'direct' | 'activity';
      memberIds: string[];
      isMember: boolean;
    }>(
      this.db,
      sql`SELECT c.type,
                 coalesce((SELECT array_agg(m.user_id::text) FROM messaging.members m WHERE m.conversation_id = c.id AND m.left_at IS NULL), '{}') AS "memberIds",
                 EXISTS (SELECT 1 FROM messaging.members m WHERE m.conversation_id = c.id AND m.user_id = ${userId} AND m.left_at IS NULL) AS "isMember"
          FROM messaging.conversations c WHERE c.id = ${conversationId}`,
    );
    if (!conv) throw new NotFoundException('Conversation not found');
    if (!conv.isMember)
      throw new ForbiddenException("You're not in this conversation.");
    return { ...conv, memberIds: conv.memberIds.map(String) };
  }
}
