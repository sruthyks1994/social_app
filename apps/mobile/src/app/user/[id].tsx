import { router, useLocalSearchParams } from 'expo-router';

import { goBack } from '@/lib/nav';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useApp } from '@/store/app-store';
import { confirm, toast } from '@/store/ui';
import { contrastSwatch, fonts, ON_SWATCH, space, stroke, swatch, type SwatchName, useTheme } from '@/theme';
import { ActivityRow } from '@/ui/activity-card';
import { VerificationBadges } from '@/ui/badges';
import { Avatar, EmptyState, Header, IconButton, ListRow } from '@/ui/components';
import { Button, Card, Chip, Divider, Row, Sticker, Txt } from '@/ui/primitives';

function Stat({ value, label, fill, tilt }: { value: string; label: string; fill: SwatchName; tilt: number }) {
  return (
    <Sticker fill={swatch[fill]} tilt={tilt} offset={3} r={16} borderColor={ON_SWATCH} style={{ flex: 1 }}>
      <View style={{ alignItems: 'center', paddingVertical: space.md }}>
        <Text style={{ fontFamily: fonts.display, fontSize: 22, color: ON_SWATCH }}>{value}</Text>
        <Text style={{ fontFamily: fonts.monoBold, fontSize: 10, color: ON_SWATCH, letterSpacing: 0.5 }}>{label.toUpperCase()}</Text>
      </View>
    </Sticker>
  );
}

export default function UserProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const user = useApp((s) => s.users.find((u) => u.id === id));
  const activities = useApp((s) => s.activities);
  const blockedIds = useApp((s) => s.blockedIds);
  const me = useApp((s) => s.me);
  const fetchUser = useApp((s) => s.fetchUser);
  const { openDirect, blockUser, unblockUser } = useApp.getState();
  const [now] = useState(Date.now);

  useEffect(() => {
    if (id) void fetchUser(id);
  }, [id, fetchUser]);

  if (!user) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
        <Header />
        <EmptyState emoji="🙈" title="Profile unavailable" body="This person may have hidden their profile." />
      </View>
    );
  }

  const blocked = blockedIds.includes(user.id);
  const hosting = activities.filter((a) => a.hostId === user.id && !a.cancelled && new Date(a.startsAt).getTime() > now);
  const shared = user.sharedInterests?.length
    ? user.sharedInterests
    : user.interests.filter((i) => me.interests.includes(i));
  const matchPct =
    typeof user.matchPct === 'number'
      ? user.matchPct
      : shared.length
        ? Math.round((100 * shared.length) / Math.max(user.interests.length, me.interests.length, 1))
        : 0;

  const block = () =>
    confirm({
      emoji: '🚫',
      title: `Block ${user.name}?`,
      body: "They won't see your profile or plans, or be able to message you. They won't be told.",
      confirmLabel: 'Block',
      destructive: true,
      onConfirm: () => {
        blockUser(user.id);
        toast(`${user.name} is blocked.`);
        goBack();
      },
    });

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 120 }} showsVerticalScrollIndicator={false}>
        <View
          style={{
            height: 140 + insets.top,
            backgroundColor: swatch[contrastSwatch(user.avatarGradient)],
            borderBottomWidth: stroke.thick,
            borderColor: c.ink,
            overflow: 'hidden',
          }}>
          <Text
            style={{
              position: 'absolute',
              left: -10,
              bottom: -18,
              fontFamily: fonts.display,
              fontSize: 96,
              color: ON_SWATCH,
              opacity: 0.12,
            }}
            numberOfLines={1}
            ellipsizeMode="clip">
            {user.name.toUpperCase()}
          </Text>
        </View>
        <Animated.View
          entering={FadeInDown.duration(500)}
          style={{ alignItems: 'center', marginTop: -56, gap: space.sm, paddingHorizontal: space.xl }}>
          <Animated.View entering={ZoomIn.springify().damping(10)} style={{ transform: [{ rotate: '4deg' }] }}>
            <Avatar name={user.name} gradient={user.avatarGradient} size={108} verified={user.badges.photo || user.badges.id} />
          </Animated.View>
          <Txt v="display" center>
            {user.name}
            {user.age ? <Txt v="display" color="textMuted">{`, ${user.age}`}</Txt> : null}
          </Txt>
          <Txt v="mono" color="textMuted" upper>
            {user.city} · {user.joinedLabel}
          </Txt>
          <VerificationBadges badges={user.badges} />
          <Txt v="body" color="textMuted" center style={{ marginTop: space.xs, maxWidth: 420 }}>
            {user.bio}
          </Txt>
        </Animated.View>

        <View style={{ padding: space.xl, gap: space.xl }}>
          <Animated.View entering={FadeInDown.delay(80).duration(500)}>
            <Row gap={space.md}>
              <Stat value={String(user.stats.hosted)} label="Hosted" fill="lime" tilt={-2} />
              <Stat value={String(user.stats.attended)} label="Attended" fill="cyan" tilt={1.5} />
              <Stat value={`${user.stats.reliability}%`} label="Show-up" fill="pink" tilt={-1} />
            </Row>
          </Animated.View>

          <Animated.View entering={FadeInDown.delay(140).duration(500)} style={{ gap: space.sm }}>
            <Row gap={space.sm}>
              <Txt v="tag" color="textMuted" upper>
                Into
              </Txt>
              {matchPct > 0 ? (
                <View
                  style={{
                    backgroundColor: swatch.lime,
                    borderRadius: 6,
                    paddingHorizontal: 6,
                    paddingVertical: 1,
                    borderWidth: 1.5,
                    borderColor: ON_SWATCH,
                  }}>
                  <Text style={{ fontFamily: fonts.monoBold, fontSize: 10, color: ON_SWATCH }}>
                    {matchPct}% MATCH
                    {shared.length ? ` · ${shared.length} SHARED` : ''}
                  </Text>
                </View>
              ) : null}
            </Row>
            <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
              {user.interests.map((i) => (
                <Chip key={i} label={i} size="sm" selected={shared.includes(i)} />
              ))}
            </Row>
            {user.sharedPlaces?.length || user.places?.length ? (
              <View style={{ gap: space.xs }}>
                <Txt v="tag" color="textMuted" upper>
                  Places
                </Txt>
                <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
                  {(user.sharedPlaces?.length
                    ? user.sharedPlaces
                    : (user.places ?? []).map((p) => p.name)
                  ).map((name) => (
                    <Chip key={name} label={name} size="sm" selected={!!user.sharedPlaces?.includes(name)} />
                  ))}
                </Row>
              </View>
            ) : null}
          </Animated.View>

          {hosting.length ? (
            <View style={{ gap: space.md, marginHorizontal: -space.xl }}>
              <Txt v="h2" style={{ marginHorizontal: space.xl }}>
                Catch {user.name} at
              </Txt>
              {hosting.map((a) => (
                <ActivityRow key={a.id} a={a} />
              ))}
            </View>
          ) : null}

          <Card padded={false}>
            <ListRow
              icon="flag"
              iconColor="orange"
              title={`Report ${user.name}`}
              onPress={() => router.push({ pathname: '/report', params: { subject: user.name } })}
            />
            <Divider />
            <ListRow
              icon="ban"
              title={blocked ? `Unblock ${user.name}` : `Block ${user.name}`}
              danger
              onPress={
                blocked
                  ? () => {
                      unblockUser(user.id);
                      toast(`${user.name} is unblocked.`);
                    }
                  : block
              }
            />
          </Card>
        </View>
      </ScrollView>

      <View style={{ position: 'absolute', top: insets.top + space.sm, left: space.lg }}>
        <IconButton name="arrow-back" label="Back" tone="glass" onPress={() => goBack()} />
      </View>

      {!blocked ? (
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            padding: space.xl,
            paddingBottom: Math.max(insets.bottom, space.lg),
            backgroundColor: c.bg,
            borderTopWidth: stroke.thick,
            borderColor: c.ink,
          }}>
          <Button
            title={`Say hi to ${user.name}  👋`}
            onPress={async () => {
              const cid = await openDirect(user.id);
              router.push(`/chat/${cid}`);
            }}
          />
        </View>
      ) : null}
    </View>
  );
}
