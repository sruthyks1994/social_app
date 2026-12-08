import { swatch } from '@/theme/tokens';
import type {
  Activity,
  Conversation,
  GradientKey,
  Me,
  Message,
  NotificationItem,
  PublicUser,
  Vibe,
} from '@/types/models';

function gradient(color: string | undefined): GradientKey {
  return color && color in swatch ? (color as GradientKey) : 'lime';
}

export function mapMe(raw: Record<string, unknown>): Me {
  const privacy = (raw.privacy ?? {}) as Me['privacy'];
  const badges = (raw.badges ?? { phone: false, photo: false, id: false }) as Me['badges'];
  return {
    id: String(raw.id),
    name: String(raw.name ?? ''),
    birthYear: Number(raw.birthYear ?? 2000),
    bio: String(raw.bio ?? ''),
    city: String(raw.city ?? 'Bengaluru'),
    avatarGradient: gradient(String(raw.avatarColor ?? raw.avatarGradient ?? 'lime')),
    photoUri: (raw.photoUrl as string | undefined) ?? (raw.photoUri as string | undefined),
    interests: Array.isArray(raw.interests) ? (raw.interests as string[]) : [],
    interestIds: Array.isArray(raw.interestIds) ? (raw.interestIds as string[]) : undefined,
    placeIds: Array.isArray(raw.placeIds) ? (raw.placeIds as string[]) : undefined,
    places: Array.isArray(raw.places)
      ? (raw.places as { id: string; name: string; area?: string }[]).map((p) => ({
          id: String(p.id),
          name: String(p.name),
          area: p.area,
        }))
      : undefined,
    badges,
    privacy: {
      discoverable: privacy.discoverable ?? true,
      showAge: privacy.showAge ?? true,
      showDistance: privacy.showDistance ?? true,
      whoCanMessage: privacy.whoCanMessage ?? 'verified',
      activityHistory: privacy.activityHistory ?? 'connections',
      showOnMap: privacy.showOnMap ?? false,
    },
    vibe: raw.vibe as Vibe | undefined,
  };
}

export function mapUser(raw: Record<string, unknown>): PublicUser {
  const badges = (raw.badges ?? { phone: false, photo: false, id: false }) as PublicUser['badges'];
  const stats = (raw.stats ?? { hosted: 0, attended: 0, reliability: 100 }) as PublicUser['stats'];
  return {
    id: String(raw.id),
    name: String(raw.name ?? ''),
    age: raw.age as number | undefined,
    bio: String(raw.bio ?? ''),
    city: String(raw.city ?? ''),
    avatarGradient: gradient(String(raw.avatarColor ?? raw.avatarGradient ?? 'lime')),
    interests: Array.isArray(raw.interests) ? (raw.interests as string[]) : [],
    badges,
    stats: {
      hosted: Number(stats.hosted ?? 0),
      attended: Number(stats.attended ?? 0),
      reliability: Number(stats.reliability ?? 100),
    },
    joinedLabel: String(raw.joinedLabel ?? ''),
    mapGeo: raw.mapGeo as PublicUser['mapGeo'],
    area: raw.area as string | undefined,
    vibe: raw.vibe as Vibe | undefined,
    lastActiveMins: raw.lastActiveMins as number | undefined,
    matchPct: typeof raw.matchPct === 'number' ? raw.matchPct : undefined,
    sharedInterests: Array.isArray(raw.sharedInterests) ? (raw.sharedInterests as string[]) : undefined,
    sharedPlaces: Array.isArray(raw.sharedPlaces) ? (raw.sharedPlaces as string[]) : undefined,
    places: Array.isArray(raw.places)
      ? (raw.places as { id: string; name: string; area?: string }[]).map((p) => ({
          id: String(p.id),
          name: String(p.name),
          area: p.area,
        }))
      : undefined,
  };
}

export function mapActivity(raw: Record<string, unknown>): Activity {
  const participants = Array.isArray(raw.participants)
    ? (raw.participants as { id: string }[])
    : [];
  const participantIds = Array.isArray(raw.participantIds)
    ? (raw.participantIds as string[])
    : participants.map((p) => p.id);
  const geo = (raw.geo ?? { lat: 12.97, lng: 77.64 }) as { lat: number; lng: number };
  return {
    id: String(raw.id),
    title: String(raw.title ?? ''),
    description: String(raw.description ?? ''),
    categoryId: raw.categoryId as Activity['categoryId'],
    format: raw.format as Activity['format'],
    hostId: String(raw.hostId),
    startsAt: String(raw.startsAt),
    durationMins: Number(raw.durationMins ?? 60),
    area: String(raw.area ?? ''),
    venue: String(raw.venue ?? ''),
    distanceKm: Number(raw.distanceKm ?? 0),
    capacity: Number(raw.capacity ?? 2),
    participantIds,
    joinPolicy: raw.joinPolicy as Activity['joinPolicy'],
    visibility: raw.visibility as Activity['visibility'],
    myStatus: (raw.myStatus as Activity['myStatus']) ?? 'none',
    conversationId: raw.conversationId as string | undefined,
    cancelled: Boolean(raw.cancelled),
    emoji: raw.emoji as string | undefined,
    geo,
  };
}

export function mapConversation(raw: Record<string, unknown>): Conversation {
  return {
    id: String(raw.id),
    type: raw.type as Conversation['type'],
    title: String(raw.title ?? 'Chat'),
    memberIds: Array.isArray(raw.memberIds) ? (raw.memberIds as string[]) : [],
    activityId: raw.activityId as string | undefined,
    gradient: gradient(String(raw.avatarColor ?? 'lime')),
    emoji: raw.emoji as string | undefined,
    unread: Number(raw.unread ?? 0),
    muted: Boolean(raw.muted),
  };
}

export function mapMessage(raw: Record<string, unknown>): Message {
  return {
    id: String(raw.id),
    conversationId: String(raw.conversationId),
    senderId: String(raw.senderId),
    body: String(raw.body ?? ''),
    createdAt: String(raw.createdAt),
    status: raw.status as Message['status'],
  };
}

export function mapNotification(raw: Record<string, unknown>): NotificationItem {
  return {
    id: String(raw.id),
    kind: raw.kind as NotificationItem['kind'],
    title: String(raw.title ?? ''),
    body: String(raw.body ?? ''),
    createdAt: String(raw.createdAt),
    read: Boolean(raw.read),
    activityId: raw.activityId as string | undefined,
    conversationId: raw.conversationId as string | undefined,
    userId: raw.userId as string | undefined,
    resolved: raw.resolved as NotificationItem['resolved'],
  };
}
