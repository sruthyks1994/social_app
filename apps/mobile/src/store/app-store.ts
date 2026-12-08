import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { api, ApiError, bindTokenStore, clientMsgId } from '@/lib/api';
import {
  mapActivity,
  mapConversation,
  mapMe,
  mapMessage,
  mapNotification,
  mapUser,
} from '@/lib/mappers';
import { swatch } from '@/theme/tokens';
import type {
  Activity,
  Conversation,
  Me,
  Message,
  NotificationItem,
  PrivacySettings,
  PublicUser,
  Vibe,
} from '@/types/models';

type ThemePref = 'system' | 'light' | 'dark';

type Tokens = { accessToken: string; refreshToken: string };

type State = {
  hydrated: boolean;
  onboarded: boolean;
  pendingPhone: string;
  tokens: Tokens | null;
  me: Me;
  themePref: ThemePref;
  users: PublicUser[];
  suggestedPeople: PublicUser[];
  activities: Activity[];
  conversations: Conversation[];
  messages: Message[];
  notifications: NotificationItem[];
  blockedIds: string[];
  typing: Record<string, string | undefined>;
  trustedContact: { name: string; phoneOnFile: boolean } | null;
  lastDevCode?: string;
};

type Actions = {
  setHydrated: () => void;
  setPendingPhone: (phone: string) => void;
  requestOtp: (phone: string) => Promise<{ channel?: string; devCode?: string }>;
  verifyOtp: (phone: string, code: string) => Promise<{ isNew: boolean; onboarded: boolean }>;
  completeOnboarding: (
    p: Pick<Me, 'name' | 'birthYear' | 'bio' | 'interests'> & {
      interestIds?: string[];
      placeIds?: string[];
    },
  ) => Promise<void>;
  bootstrap: () => Promise<void>;
  loadFeed: (filters?: {
    radiusKm?: number;
    category?: string;
    q?: string;
    when?: 'any' | 'today' | 'weekend' | 'week';
    format?: 'any' | 'group' | 'one_on_one';
    verifiedHosts?: boolean;
    openOnly?: boolean;
  }) => Promise<void>;
  refreshActivity: (id: string) => Promise<void>;
  updateProfile: (
    p: Partial<Pick<Me, 'name' | 'bio' | 'interests' | 'interestIds' | 'placeIds' | 'places' | 'avatarGradient' | 'photoUri'>>,
  ) => Promise<void>;
  uploadPhoto: (uri: string, contentType?: 'image/jpeg' | 'image/png' | 'image/webp', base64?: string) => Promise<string>;
  updatePrivacy: (p: Partial<PrivacySettings>) => Promise<void>;
  setThemePref: (t: ThemePref) => void;
  verify: (kind: 'photo' | 'id') => Promise<{ status: string; sessionUrl?: string }>;
  joinActivity: (id: string) => Promise<void>;
  leaveActivity: (id: string) => Promise<void>;
  createActivity: (
    a: Omit<Activity, 'id' | 'hostId' | 'participantIds' | 'myStatus' | 'distanceKm' | 'geo'>,
  ) => Promise<string>;
  cancelActivity: (id: string) => Promise<void>;
  approveRequest: (activityId: string, userId: string) => Promise<void>;
  declineRequest: (activityId: string, userId: string) => Promise<void>;
  checkIn: (activityId: string) => Promise<void>;
  markAttendance: (activityId: string, userId: string, attendance: 'present' | 'no_show') => Promise<void>;
  createInstantPlan: () => Promise<string>;
  sendMessage: (conversationId: string, body: string) => Promise<void>;
  markConversationRead: (id: string) => Promise<void>;
  openDirect: (userId: string) => Promise<string>;
  loadMessages: (conversationId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  blockUser: (userId: string) => Promise<void>;
  unblockUser: (userId: string) => Promise<void>;
  report: (subject: string, reason: string) => Promise<void>;
  signOut: () => Promise<void>;
  setVibe: (v: (Vibe & { hours?: number }) | null) => Promise<void>;
  setLocation: (lat: number, lng: number) => Promise<void>;
  loadTrustedContact: () => Promise<void>;
  setTrustedContact: (name: string, phone: string) => Promise<void>;
  clearTrustedContact: () => Promise<void>;
  sharePlan: (activityId: string) => Promise<{ shareUrl: string; contactName: string }>;
  triggerSos: (opts?: { activityId?: string; note?: string }) => Promise<void>;
  fetchUser: (id: string) => Promise<PublicUser | null>;
};

const freshMe: Me = {
  id: '',
  name: '',
  birthYear: 2000,
  bio: '',
  city: 'Bengaluru',
  avatarGradient: 'lime',
  interests: [],
  badges: { phone: false, photo: false, id: false },
  privacy: {
    discoverable: true,
    showAge: true,
    showDistance: true,
    whoCanMessage: 'verified',
    activityHistory: 'connections',
    showOnMap: false,
  },
};

const emptyLists = () => ({
  users: [] as PublicUser[],
  suggestedPeople: [] as PublicUser[],
  activities: [] as Activity[],
  conversations: [] as Conversation[],
  messages: [] as Message[],
  notifications: [] as NotificationItem[],
  blockedIds: [] as string[],
  typing: {} as Record<string, string | undefined>,
  trustedContact: null as State['trustedContact'],
});

function upsertActivity(list: Activity[], a: Activity) {
  const i = list.findIndex((x) => x.id === a.id);
  if (i < 0) return [a, ...list];
  const next = list.slice();
  next[i] = a;
  return next;
}

function collectUsers(activities: Activity[], extra: PublicUser[] = []) {
  const map = new Map<string, PublicUser>();
  for (const u of extra) map.set(u.id, u);
  return [...map.values()];
}

export const useApp = create<State & Actions>()(
  persist(
    (set, get) => {
      bindTokenStore({
        get: () => get().tokens,
        set: (t) => set({ tokens: t, onboarded: t ? get().onboarded : false }),
      });

      return {
        hydrated: false,
        onboarded: false,
        pendingPhone: '',
        tokens: null,
        me: freshMe,
        themePref: 'dark',
        ...emptyLists(),

        setHydrated: () => set({ hydrated: true }),
        setPendingPhone: (phone) => set({ pendingPhone: phone }),

        requestOtp: async (phone) => {
          const res = await api<{ expiresInSec: number; channel?: string; devCode?: string }>(
            '/auth/otp/request',
            { method: 'POST', auth: false, json: { phone } },
          );
          set({ pendingPhone: phone, lastDevCode: res.devCode });
          return res;
        },

        verifyOtp: async (phone, code) => {
          const res = await api<{
            accessToken: string;
            refreshToken: string;
            isNew: boolean;
            user: Record<string, unknown>;
          }>('/auth/otp/verify', {
            method: 'POST',
            auth: false,
            json: { phone, code, deviceName: 'Gather Mobile' },
          });
          const me = mapMe(res.user);
          set({
            tokens: { accessToken: res.accessToken, refreshToken: res.refreshToken },
            me,
            onboarded: Boolean(res.user.onboarded),
          });
          if (res.user.onboarded) await get().bootstrap();
          return { isNew: res.isNew, onboarded: Boolean(res.user.onboarded) };
        },

        completeOnboarding: async (p) => {
          const me = await api<Record<string, unknown>>('/me', {
            method: 'PATCH',
            json: {
              name: p.name,
              birthYear: p.birthYear,
              bio: p.bio,
              ...(p.interestIds?.length
                ? { interestIds: p.interestIds.filter((id) => !id.startsWith('local-')) }
                : { interests: p.interests }),
              ...(p.placeIds?.length ? { placeIds: p.placeIds } : {}),
              // Keep label fallback when local-only ids remain.
              ...(p.interestIds?.some((id) => id.startsWith('local-')) ? { interests: p.interests } : {}),
            },
          });
          set({ me: mapMe(me), onboarded: true });
          await get().bootstrap();
        },

        loadFeed: async (filters = {}) => {
          if (!get().tokens) return;
          const qs = new URLSearchParams();
          qs.set('radiusKm', String(filters.radiusKm ?? 12));
          if (filters.category && filters.category !== 'all') qs.set('category', filters.category);
          if (filters.q?.trim()) qs.set('q', filters.q.trim());
          if (filters.when && filters.when !== 'any') qs.set('when', filters.when);
          if (filters.format && filters.format !== 'any') qs.set('format', filters.format);
          if (filters.verifiedHosts) qs.set('verifiedHosts', 'true');
          if (filters.openOnly) qs.set('openOnly', 'true');
          const [activities, mineGoing, mineHosting, mineReq] = await Promise.all([
            api<Record<string, unknown>[]>(`/activities?${qs}`),
            api<Record<string, unknown>[]>('/me/activities?status=going'),
            api<Record<string, unknown>[]>('/me/activities?status=hosting'),
            api<Record<string, unknown>[]>('/me/activities?status=requested'),
          ]);
          const byId = new Map<string, Activity>();
          for (const raw of [...activities, ...mineGoing, ...mineHosting, ...mineReq]) {
            const a = mapActivity(raw);
            byId.set(a.id, a);
          }
          set({
            activities: [...byId.values()].sort(
              (a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime(),
            ),
          });
        },

        bootstrap: async () => {
          if (!get().tokens) return;
          try {
            const [meRaw, activities, mineGoing, mineHosting, mineReq, conversations, notifications, blocks, map, peopleRes] =
              await Promise.all([
                api<Record<string, unknown>>('/me'),
                api<Record<string, unknown>[]>('/activities?radiusKm=12'),
                api<Record<string, unknown>[]>('/me/activities?status=going'),
                api<Record<string, unknown>[]>('/me/activities?status=hosting'),
                api<Record<string, unknown>[]>('/me/activities?status=requested'),
                api<Record<string, unknown>[]>('/conversations'),
                api<Record<string, unknown>[]>('/notifications'),
                api<{ userIds: string[] }>('/blocks'),
                api<{
                  people: {
                    user: Record<string, unknown>;
                    geo: { lat: number; lng: number };
                    area?: string;
                    vibe?: Vibe;
                    matchPct?: number;
                    sharedInterests?: string[];
                    sharedPlaces?: string[];
                  }[];
                  plans: Record<string, unknown>[];
                }>('/map?radiusKm=12'),
                api<{
                  people: {
                    user: Record<string, unknown>;
                    distance?: string;
                    matchPct?: number;
                    sharedInterests?: string[];
                    sharedPlaces?: string[];
                    vibe?: Vibe;
                    area?: string;
                  }[];
                }>('/people?radiusKm=12').catch(() => ({ people: [] })),
              ]);

            const byId = new Map<string, Activity>();
            for (const raw of [...activities, ...mineGoing, ...mineHosting, ...mineReq, ...map.plans]) {
              const a = mapActivity(raw);
              byId.set(a.id, a);
            }
            const activityList = [...byId.values()].sort(
              (a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime(),
            );

            const users: PublicUser[] = map.people.map((p) => {
              const u = mapUser(p.user);
              return {
                ...u,
                mapGeo: p.geo,
                area: p.area,
                vibe: p.vibe,
                matchPct: p.matchPct,
                sharedInterests: p.sharedInterests,
                sharedPlaces: p.sharedPlaces,
              };
            });

            const suggestedPeople: PublicUser[] = (peopleRes.people ?? []).map((p) => {
              const u = mapUser(p.user);
              return {
                ...u,
                area: p.area ?? u.area,
                vibe: p.vibe ?? u.vibe,
                matchPct: p.matchPct,
                sharedInterests: p.sharedInterests,
                sharedPlaces: p.sharedPlaces,
              };
            });

            for (const raw of [...activities, ...mineGoing, ...mineHosting, ...mineReq]) {
              const host = raw.host as Record<string, unknown> | undefined;
              if (host?.id) {
                const existing = users.find((u) => u.id === String(host.id));
                if (!existing) {
                  users.push(
                    mapUser({
                      ...host,
                      bio: '',
                      city: '',
                      interests: [],
                      badges: { phone: false, photo: Boolean(host.verified), id: false },
                      stats: { hosted: 0, attended: 0, reliability: 100 },
                      joinedLabel: '',
                    }),
                  );
                }
              }
              for (const p of (raw.participants as Record<string, unknown>[] | undefined) ?? []) {
                if (!users.some((u) => u.id === String(p.id))) {
                  users.push(
                    mapUser({
                      ...p,
                      bio: '',
                      city: '',
                      interests: [],
                      badges: { phone: false, photo: Boolean(p.verified), id: false },
                      stats: { hosted: 0, attended: 0, reliability: 100 },
                      joinedLabel: '',
                    }),
                  );
                }
              }
            }

            set({
              me: mapMe(meRaw),
              activities: activityList,
              conversations: conversations.map(mapConversation),
              notifications: notifications.map(mapNotification),
              blockedIds: blocks.userIds,
              users: collectUsers(activityList, users),
              suggestedPeople,
            });
            await get().loadTrustedContact();
          } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
              set({ tokens: null, onboarded: false, me: freshMe, ...emptyLists() });
            }
            throw err;
          }
        },

        refreshActivity: async (id) => {
          const raw = await api<Record<string, unknown>>(`/activities/${id}`);
          const a = mapActivity(raw);
          set((s) => ({ activities: upsertActivity(s.activities, a) }));
        },

        updateProfile: async (p) => {
          const realInterestIds = p.interestIds?.filter((id) => !id.startsWith('local-'));
          const me = await api<Record<string, unknown>>('/me', {
            method: 'PATCH',
            json: {
              name: p.name,
              bio: p.bio,
              avatarColor: p.avatarGradient,
              ...(realInterestIds?.length
                ? { interestIds: realInterestIds }
                : p.interests
                  ? { interests: p.interests }
                  : {}),
              ...(p.placeIds ? { placeIds: p.placeIds } : {}),
            },
          });
          set({ me: { ...mapMe(me), photoUri: p.photoUri ?? mapMe(me).photoUri ?? get().me.photoUri } });
        },

        uploadPhoto: async (uri, contentType = 'image/jpeg', base64) => {
          let dataBase64 = base64;
          if (!dataBase64) {
            const res = await fetch(uri);
            const buf = await res.arrayBuffer();
            const bytes = new Uint8Array(buf);
            let binary = '';
            for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
            dataBase64 = globalThis.btoa(binary);
          }
          const out = await api<{ id: string; photoUrl: string }>('/me/photos', {
            method: 'POST',
            json: { contentType, dataBase64 },
          });
          set((s) => ({ me: { ...s.me, photoUri: out.photoUrl } }));
          return out.photoUrl;
        },

        updatePrivacy: async (p) => {
          const privacy = await api<PrivacySettings>('/me/privacy', { method: 'PATCH', json: p });
          set((s) => ({ me: { ...s.me, privacy: { ...s.me.privacy, ...privacy } } }));
        },

        setThemePref: (t) => set({ themePref: t }),

        verify: async (kind) => {
          const res = await api<{ type: string; status: string; sessionUrl?: string }>('/me/verifications', {
            method: 'POST',
            json: { type: kind },
          });
          if (res.status === 'verified') {
            set((s) => ({ me: { ...s.me, badges: { ...s.me.badges, [kind]: true } } }));
          }
          return res;
        },

        joinActivity: async (id) => {
          const raw = await api<Record<string, unknown>>(`/activities/${id}/participation`, { method: 'POST' });
          set((s) => ({ activities: upsertActivity(s.activities, mapActivity(raw)) }));
          await get().bootstrap().catch(() => undefined);
        },

        leaveActivity: async (id) => {
          const raw = await api<Record<string, unknown>>(`/activities/${id}/participation`, { method: 'DELETE' });
          set((s) => ({ activities: upsertActivity(s.activities, mapActivity(raw)) }));
        },

        createActivity: async (input) => {
          const raw = await api<Record<string, unknown>>('/activities', {
            method: 'POST',
            json: {
              title: input.title,
              description: input.description,
              categoryId: input.categoryId,
              format: input.format,
              startsAt: input.startsAt,
              durationMins: input.durationMins,
              area: input.area,
              venue: input.venue,
              capacity: input.capacity,
              joinPolicy: input.joinPolicy,
              visibility: input.visibility,
              emoji: input.emoji,
            },
          });
          const a = mapActivity(raw);
          set((s) => ({ activities: upsertActivity(s.activities, a) }));
          await get().bootstrap().catch(() => undefined);
          return a.id;
        },

        cancelActivity: async (id) => {
          const raw = await api<Record<string, unknown>>(`/activities/${id}/cancel`, { method: 'POST' });
          set((s) => ({ activities: upsertActivity(s.activities, mapActivity(raw)) }));
        },

        approveRequest: async (activityId, userId) => {
          const raw = await api<Record<string, unknown>>(
            `/activities/${activityId}/requests/${userId}/approve`,
            { method: 'POST' },
          );
          set((s) => ({
            activities: upsertActivity(s.activities, mapActivity(raw)),
            notifications: s.notifications.map((n) =>
              n.kind === 'join_request' && n.activityId === activityId && n.userId === userId
                ? { ...n, read: true, resolved: 'approved' as const }
                : n,
            ),
          }));
        },

        declineRequest: async (activityId, userId) => {
          await api(`/activities/${activityId}/requests/${userId}/decline`, { method: 'POST' });
          set((s) => ({
            notifications: s.notifications.map((n) =>
              n.kind === 'join_request' && n.activityId === activityId && n.userId === userId
                ? { ...n, read: true, resolved: 'declined' as const }
                : n,
            ),
          }));
        },

        checkIn: async (activityId) => {
          const raw = await api<Record<string, unknown>>(`/activities/${activityId}/check-in`, { method: 'POST' });
          set((s) => ({ activities: upsertActivity(s.activities, mapActivity(raw)) }));
        },

        markAttendance: async (activityId, userId, attendance) => {
          const raw = await api<Record<string, unknown>>(`/activities/${activityId}/attendance/${userId}`, {
            method: 'POST',
            json: { attendance },
          });
          set((s) => ({ activities: upsertActivity(s.activities, mapActivity(raw)) }));
        },

        createInstantPlan: async () => {
          const raw = await api<Record<string, unknown>>('/vibes/instant-plan', { method: 'POST', json: {} });
          const a = mapActivity(raw);
          set((s) => ({ activities: upsertActivity(s.activities, a) }));
          await get().bootstrap().catch(() => undefined);
          return a.id;
        },

        sendMessage: async (conversationId, body) => {
          const optimistic: Message = {
            id: clientMsgId(),
            conversationId,
            senderId: get().me.id,
            body,
            createdAt: new Date().toISOString(),
            status: 'sending',
          };
          set((s) => ({ messages: [...s.messages, optimistic] }));
          try {
            const raw = await api<Record<string, unknown>>(`/conversations/${conversationId}/messages`, {
              method: 'POST',
              json: { clientMsgId: optimistic.id, body },
            });
            const msg = mapMessage(raw);
            set((s) => ({
              messages: s.messages.map((m) => (m.id === optimistic.id ? { ...msg, status: 'sent' } : m)),
            }));
          } catch (err) {
            set((s) => ({ messages: s.messages.filter((m) => m.id !== optimistic.id) }));
            throw err;
          }
        },

        markConversationRead: async (id) => {
          await api(`/conversations/${id}/read`, { method: 'POST' });
          set((s) => ({ conversations: s.conversations.map((c) => (c.id === id ? { ...c, unread: 0 } : c)) }));
        },

        openDirect: async (userId) => {
          const raw = await api<Record<string, unknown>>('/conversations/direct', {
            method: 'POST',
            json: { userId },
          });
          const c = mapConversation(raw);
          set((s) => ({
            conversations: s.conversations.some((x) => x.id === c.id) ? s.conversations : [c, ...s.conversations],
          }));
          return c.id;
        },

        loadMessages: async (conversationId) => {
          const list = await api<Record<string, unknown>[]>(`/conversations/${conversationId}/messages`);
          const mapped = list.map(mapMessage);
          set((s) => ({
            messages: [
              ...s.messages.filter((m) => m.conversationId !== conversationId),
              ...mapped,
            ],
          }));
        },

        markAllNotificationsRead: async () => {
          await api('/notifications/read-all', { method: 'POST' });
          set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) }));
        },

        blockUser: async (userId) => {
          await api(`/blocks/${userId}`, { method: 'POST' });
          set((s) => ({
            blockedIds: s.blockedIds.includes(userId) ? s.blockedIds : [...s.blockedIds, userId],
            conversations: s.conversations.filter((c) => !(c.type === 'direct' && c.memberIds.includes(userId))),
          }));
        },

        unblockUser: async (userId) => {
          await api(`/blocks/${userId}`, { method: 'DELETE' });
          set((s) => ({ blockedIds: s.blockedIds.filter((b) => b !== userId) }));
        },

        report: async (subject, reason) => {
          const [subjectType, subjectId] = subject.includes(':') ? subject.split(':', 2) : ['user', subject];
          const allowed = ['fake', 'harassment', 'unsafe', 'inappropriate', 'spam', 'other'] as const;
          const mapped = allowed.includes(reason as (typeof allowed)[number])
            ? (reason as (typeof allowed)[number])
            : 'other';
          await api('/reports', {
            method: 'POST',
            json: {
              subjectType: subjectType === 'activity' ? 'activity' : 'user',
              subjectId: subjectId || subject,
              reason: mapped,
            },
          });
        },

        signOut: async () => {
          try {
            if (get().tokens) await api('/auth/logout', { method: 'POST' });
          } catch {
            /* ignore */
          }
          set({ onboarded: false, pendingPhone: '', tokens: null, me: freshMe, ...emptyLists() });
        },

        setVibe: async (v) => {
          if (!v) {
            await api('/me/vibe', { method: 'DELETE' });
            set((s) => ({ me: { ...s.me, vibe: undefined } }));
            return;
          }
          const hours = v.hours ?? 2;
          const res = await api<Vibe>('/me/vibe', {
            method: 'PUT',
            json: { emoji: v.emoji, text: v.text, hours },
          });
          set((s) => ({ me: { ...s.me, vibe: res } }));
        },

        setLocation: async (lat, lng) => {
          await api('/me/location', { method: 'PUT', json: { lat, lng } });
        },

        loadTrustedContact: async () => {
          const res = await api<{ name: string; phoneOnFile: boolean } | null>('/me/trusted-contact');
          set({ trustedContact: res });
        },

        setTrustedContact: async (name, phone) => {
          const res = await api<{ name: string; phoneOnFile: boolean }>('/me/trusted-contact', {
            method: 'PUT',
            json: { name, phone },
          });
          set({ trustedContact: res });
        },

        clearTrustedContact: async () => {
          await api('/me/trusted-contact', { method: 'DELETE' });
          set({ trustedContact: null });
        },

        sharePlan: async (activityId) => {
          const res = await api<{ shareUrl: string; contactName: string }>('/me/plan-share', {
            method: 'POST',
            json: { activityId },
          });
          return res;
        },

        triggerSos: async (opts) => {
          await api('/me/sos', { method: 'POST', json: opts ?? {} });
        },

        fetchUser: async (id) => {
          try {
            const raw = await api<Record<string, unknown>>(`/users/${id}`);
            const u = mapUser(raw);
            set((s) => ({
              users: s.users.some((x) => x.id === u.id) ? s.users.map((x) => (x.id === u.id ? u : x)) : [...s.users, u],
            }));
            return u;
          } catch {
            return null;
          }
        },
      };
    },
    {
      name: 'gather-app',
      version: 9,
      migrate: (persisted) => {
        const p = persisted as Partial<State>;
        return {
          onboarded: false,
          tokens: null,
          pendingPhone: '',
          me: p.me
            ? {
                ...freshMe,
                ...p.me,
                avatarGradient: p.me.avatarGradient in swatch ? p.me.avatarGradient : 'lime',
                privacy: { ...freshMe.privacy, ...p.me.privacy },
              }
            : freshMe,
          themePref: p.themePref && p.themePref !== 'system' ? p.themePref : 'dark',
          ...emptyLists(),
        } as unknown as State & Actions;
      },
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ hydrated: _h, typing: _t, messages: _m, lastDevCode: _d, ...rest }) => rest,
      onRehydrateStorage: () => (state) => {
        state?.setHydrated();
        if (state?.tokens && state.onboarded) {
          void state.bootstrap().catch(() => undefined);
        }
      },
    },
  ),
);

export const selectUser = (id: string) => (s: State) => s.users.find((u) => u.id === id) ?? (s.me.id === id ? ({
  id: s.me.id,
  name: s.me.name,
  bio: s.me.bio,
  city: s.me.city,
  avatarGradient: s.me.avatarGradient,
  interests: s.me.interests,
  badges: s.me.badges,
  stats: { hosted: 0, attended: 0, reliability: 100 },
  joinedLabel: 'You',
} satisfies PublicUser) : undefined);
