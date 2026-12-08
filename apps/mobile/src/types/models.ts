import type { SwatchName } from '@/theme/tokens';

/**
 * Client-side models. These mirror the public API contracts from the architecture plan:
 * private data (phone, exact birthdate, exact location, verification documents) never appears here.
 */

export type VerificationBadges = {
  phone: boolean;
  photo: boolean;
  id: boolean;
};

/** A point on the map. For people this is always an approximate, server-fuzzed position — never a real GPS fix. */
export type Geo = { lat: number; lng: number };

/** A short-lived "what I'm up for" status shown on the map. Expires automatically. */
export type Vibe = { emoji: string; text: string; expiresAt: string };

export type PlaceFavorite = {
  id: string;
  name: string;
  area?: string;
};

export type InterestTag = {
  id: string;
  name: string;
  kind: 'parent' | 'sub';
  parentId?: string | null;
};

export type PublicUser = {
  id: string;
  name: string;
  age?: number; // only present when the user allows showing age
  bio: string;
  city: string;
  avatarGradient: GradientKey;
  interests: string[];
  badges: VerificationBadges;
  stats: { hosted: number; attended: number; reliability: number };
  joinedLabel: string;
  /** Present only if the person opted in to the map. Snapped to a ~500 m grid by the server. */
  mapGeo?: Geo;
  area?: string;
  vibe?: Vibe;
  lastActiveMins?: number;
  matchPct?: number;
  sharedInterests?: string[];
  sharedPlaces?: string[];
  places?: PlaceFavorite[];
};

export type GradientKey = SwatchName;

export type CategoryId =
  | 'coffee'
  | 'sports'
  | 'outdoors'
  | 'food'
  | 'music'
  | 'games'
  | 'art'
  | 'wellness'
  | 'tech'
  | 'learning'
  | 'kpop'
  | 'bl'
  | 'date';

export type Category = { id: CategoryId; label: string; emoji: string; gradient: GradientKey };

export type ActivityFormat = 'one_on_one' | 'group';
export type JoinPolicy = 'open' | 'approval';
export type Visibility = 'public' | 'verified_only';
export type ParticipationStatus = 'none' | 'requested' | 'approved' | 'host';

export type Activity = {
  id: string;
  title: string;
  description: string;
  categoryId: CategoryId;
  format: ActivityFormat;
  hostId: string;
  startsAt: string; // ISO
  durationMins: number;
  area: string; // approximate area shown publicly
  venue: string; // exact venue, shown only after approval
  distanceKm: number; // bucketed on display
  capacity: number;
  participantIds: string[];
  joinPolicy: JoinPolicy;
  visibility: Visibility;
  myStatus: ParticipationStatus;
  conversationId?: string;
  cancelled?: boolean;
  emoji?: string; // overrides the category emoji
  /** Area-level map position (centre of `area`), not the exact venue. */
  geo: Geo;
};

export type Message = {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: string;
  status?: 'sending' | 'sent' | 'read';
};

export type Conversation = {
  id: string;
  type: 'direct' | 'activity';
  title: string;
  memberIds: string[];
  activityId?: string;
  gradient: GradientKey;
  emoji?: string;
  unread: number;
  muted?: boolean;
};

export type NotificationItem = {
  id: string;
  kind: 'join_request' | 'approved' | 'reminder' | 'message' | 'new_activity' | 'verification';
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  activityId?: string;
  conversationId?: string;
  userId?: string;
  resolved?: 'approved' | 'declined';
};

export type PrivacySettings = {
  discoverable: boolean;
  showAge: boolean;
  showDistance: boolean;
  whoCanMessage: 'everyone' | 'verified' | 'nobody';
  activityHistory: 'public' | 'connections' | 'private';
  /** Opt-in: appear on other people's map at an approximate (~500 m) position. Off by default. */
  showOnMap: boolean;
};

export type Me = {
  id: string;
  name: string;
  birthYear: number;
  bio: string;
  city: string;
  avatarGradient: GradientKey;
  photoUri?: string;
  interests: string[];
  interestIds?: string[];
  placeIds?: string[];
  places?: PlaceFavorite[];
  badges: VerificationBadges;
  privacy: PrivacySettings;
  vibe?: Vibe;
};
