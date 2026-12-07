import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';

import { goBack } from '@/lib/nav';
import { Share, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeInDown,
  FadeOutUp,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  ZoomIn,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CATEGORIES } from '@/data/seed';
import { distanceLabel, durationLabel, whenLabel } from '@/lib/format';
import { useApp } from '@/store/app-store';
import { confirm, toast } from '@/store/ui';
import { fonts, ON_SWATCH, radius, space, stroke, swatch, type SwatchName, useTheme } from '@/theme';
import { Avatar, EmptyState, Header, IconButton, type IconName } from '@/ui/components';
import { Button, Card, Pill, PressableScale, Row, tap, Txt } from '@/ui/primitives';

const COVER = 290;

function InfoRow({ icon, fill, title, subtitle }: { icon: IconName; fill: SwatchName; title: string; subtitle?: string }) {
  return (
    <Row gap={space.md}>
      <View style={[styles.infoIcon, { backgroundColor: swatch[fill] }]}>
        <Ionicons name={icon} size={20} color={ON_SWATCH} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt v="h3">{title}</Txt>
        {subtitle ? (
          <Txt v="caption" color="textMuted">
            {subtitle}
          </Txt>
        ) : null}
      </View>
    </Row>
  );
}

export default function ActivityDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const a = useApp((s) => s.activities.find((x) => x.id === id));
  const users = useApp((s) => s.users);
  const me = useApp((s) => s.me);
  const notifications = useApp((s) => s.notifications);
  const { joinActivity, leaveActivity, cancelActivity, approveRequest, declineRequest, openDirect, checkIn, sharePlan, triggerSos } =
    useApp.getState();

  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    y.value = e.contentOffset.y;
  });
  const coverStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(y.value, [-200, 0, COVER], [-100, 0, COVER * 0.45]) }],
  }));
  const emojiStyle = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${interpolate(y.value, [-200, 0, COVER], [-30, -8, 20])}deg` },
      { scale: interpolate(y.value, [-200, 0], [1.4, 1], 'clamp') },
    ],
  }));
  const barStyle = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [COVER - 140, COVER - 80], [0, 1], 'clamp') }));

  if (!a) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
        <Header />
        <EmptyState emoji="🫥" title="Plan not found" body="The host may have removed it." />
      </View>
    );
  }

  const requests = notifications.filter((n) => n.kind === 'join_request' && n.activityId === id && !n.resolved);
  const cat = CATEGORIES.find((x) => x.id === a.categoryId)!;
  const host = a.hostId === me.id ? null : users.find((u) => u.id === a.hostId);
  const isMember = a.myStatus === 'approved' || a.myStatus === 'host';
  const full = a.participantIds.length >= a.capacity;
  const iAmVerified = me.badges.photo || me.badges.id;
  const needsVerification = a.visibility === 'verified_only' && !iAmVerified;
  const people = a.participantIds.map((pid) => {
    if (pid === me.id) return { id: me.id, name: me.name || 'You', gradient: me.avatarGradient, uri: me.photoUri, verified: iAmVerified };
    const u = users.find((x) => x.id === pid);
    return {
      id: pid,
      name: u?.name ?? '?',
      gradient: u?.avatarGradient ?? ('lime' as const),
      uri: undefined,
      verified: !!(u?.badges.photo || u?.badges.id),
    };
  });

  const primary = (() => {
    if (a.cancelled) return <Button title="This plan was cancelled" disabled variant="secondary" />;
    if (isMember)
      return (
        <Button
          title="Open group chat"
          icon={<Ionicons name="chatbubbles" size={18} color={ON_SWATCH} />}
          onPress={() => a.conversationId && router.push(`/chat/${a.conversationId}`)}
        />
      );
    if (a.myStatus === 'requested')
      return (
        <Button
          title="Requested · Withdraw"
          variant="secondary"
          onPress={() =>
            confirm({
              emoji: '🫣',
              title: 'Withdraw request?',
              body: 'You can ask again later.',
              confirmLabel: 'Withdraw',
              destructive: true,
              onConfirm: () => leaveActivity(a.id),
            })
          }
        />
      );
    if (full) return <Button title="Full house" disabled variant="secondary" />;
    if (needsVerification)
      return (
        <Button
          title="Verify to join"
          color="violet"
          icon={<Ionicons name="shield-checkmark" size={18} color={ON_SWATCH} />}
          onPress={() => router.push('/verify')}
        />
      );
    return (
      <Button
        title={a.joinPolicy === 'approval' ? 'Ask to join  →' : "I'm in  →"}
        onPress={async () => {
          try {
            await joinActivity(a.id);
            tap('success');
            toast(
              a.joinPolicy === 'approval' ? 'Request sent. The host will review it.' : "You're in! Say hi in the group chat 🎉",
              'success',
            );
          } catch (err) {
            toast(err instanceof Error ? err.message : 'Could not join', 'danger');
          }
        }}
      />
    );
  })();

  const canCheckIn = (() => {
    if (!isMember || a.cancelled) return false;
    const start = new Date(a.startsAt).getTime();
    const end = start + a.durationMins * 60_000;
    const now = Date.now();
    return now >= start - 30 * 60_000 && now <= end + 2 * 60 * 60_000;
  })();

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 150 }}>
        <Animated.View
          style={[
            { height: COVER + insets.top, backgroundColor: swatch[cat.gradient], alignItems: 'center', justifyContent: 'center' },
            coverStyle,
          ]}>
          <Text style={[styles.watermark, { color: ON_SWATCH }]} numberOfLines={1} ellipsizeMode="clip">
            {cat.label.toUpperCase()} {cat.label.toUpperCase()}
          </Text>
          <Animated.View entering={ZoomIn.duration(600).springify().damping(9)} style={emojiStyle}>
            <Text style={{ fontSize: 120, marginTop: insets.top }}>{a.emoji ?? cat.emoji}</Text>
          </Animated.View>
        </Animated.View>

        <View style={[styles.sheet, { backgroundColor: c.bg, borderColor: c.ink }]}>
          <Animated.View entering={FadeInDown.duration(500)} style={{ gap: space.md }}>
            <Row gap={6} style={{ flexWrap: 'wrap' }}>
              <Pill tone={cat.gradient} label={cat.label} />
              <Pill label={a.format === 'one_on_one' ? 'One-on-one' : 'Group'} />
              {a.joinPolicy === 'approval' ? <Pill tone="warning" label="Host approves" /> : <Pill tone="success" label="Instant join" />}
              {a.visibility === 'verified_only' ? (
                <Pill tone="violet" label="Verified only" icon={<Ionicons name="shield-checkmark" size={10} color={ON_SWATCH} />} />
              ) : null}
            </Row>
            <Txt v="display">{a.title}</Txt>
          </Animated.View>

          <Animated.View entering={FadeInDown.delay(80).duration(500)}>
            <Card>
              <View style={{ gap: space.lg }}>
                <InfoRow icon="calendar" fill="lime" title={whenLabel(a.startsAt)} subtitle={durationLabel(a.durationMins)} />
                <InfoRow
                  icon={isMember ? 'location' : 'eye-off'}
                  fill="cyan"
                  title={isMember ? a.venue : `${a.area} area`}
                  subtitle={
                    isMember
                      ? `${a.area} · ${distanceLabel(a.distanceKm)} away`
                      : `${distanceLabel(a.distanceKm)} away · exact spot unlocks when you're in`
                  }
                />
                <InfoRow
                  icon="people"
                  fill="pink"
                  title={`${a.participantIds.length} of ${a.capacity} going`}
                  subtitle={full ? 'No spots left' : `${a.capacity - a.participantIds.length} spots left`}
                />
              </View>
            </Card>
          </Animated.View>

          {host ? (
            <Animated.View entering={FadeInDown.delay(140).duration(500)}>
              <Card fill={swatch.yellow} tilt={-1}>
                <Row gap={space.md}>
                  <PressableScale
                    onPress={() => router.push(`/user/${host.id}`)}
                    style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md }}
                    accessibilityRole="button"
                    accessibilityLabel={`View host ${host.name}`}>
                    <Avatar
                      name={host.name}
                      gradient={host.avatarGradient}
                      size={52}
                      verified={host.badges.id || host.badges.photo}
                      ring={ON_SWATCH}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontFamily: fonts.monoBold, fontSize: 10, color: ON_SWATCH, letterSpacing: 0.6 }}>HOSTED BY</Text>
                      <Text style={{ fontFamily: fonts.display, fontSize: 18, color: ON_SWATCH }}>{host.name}</Text>
                      <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: ON_SWATCH }}>
                        {host.stats.hosted} hosted · {host.stats.reliability}% show-up
                      </Text>
                    </View>
                  </PressableScale>
                  <IconButton
                    name="chatbubble-ellipses"
                    label={`Message ${host.name}`}
                    tone="glass"
                    onPress={async () => {
                      const cid = await openDirect(host.id);
                      router.push(`/chat/${cid}`);
                    }}
                  />
                </Row>
              </Card>
            </Animated.View>
          ) : null}

          <Animated.View entering={FadeInDown.delay(200).duration(500)} style={{ gap: space.sm }}>
            <Txt v="h2">The deets</Txt>
            <Txt v="body" color="textMuted" style={{ fontSize: 16, lineHeight: 25 }}>
              {a.description}
            </Txt>
          </Animated.View>

          {a.myStatus === 'host' && requests.length > 0 ? (
            <Animated.View entering={FadeInDown.delay(220).duration(500)} style={{ gap: space.md }}>
              <Row gap={space.sm}>
                <Txt v="h2">Knock knock</Txt>
                <Pill tone="pink" label={`${requests.length} request${requests.length > 1 ? 's' : ''}`} />
              </Row>
              {requests.map((r) => {
                const u = users.find((x) => x.id === r.userId);
                if (!u) return null;
                return (
                  <Animated.View key={r.id} exiting={FadeOutUp}>
                    <Card>
                      <Row gap={space.md}>
                        <PressableScale onPress={() => router.push(`/user/${u.id}`)} accessibilityLabel={`View ${u.name}`}>
                          <Avatar name={u.name} gradient={u.avatarGradient} size={46} verified={u.badges.id || u.badges.photo} />
                        </PressableScale>
                        <View style={{ flex: 1 }}>
                          <Txt v="h3">{u.name}</Txt>
                          <Txt v="caption" color="textMuted">
                            {u.stats.attended} attended · {u.stats.reliability}% show-up
                          </Txt>
                        </View>
                        <IconButton name="close" label={`Decline ${u.name}`} color={c.danger} onPress={() => declineRequest(a.id, u.id)} />
                        <IconButton
                          name="checkmark"
                          label={`Approve ${u.name}`}
                          tone="lime"
                          onPress={() => {
                            tap('success');
                            approveRequest(a.id, u.id);
                            toast(`${u.name} is in!`, 'success');
                          }}
                        />
                      </Row>
                    </Card>
                  </Animated.View>
                );
              })}
            </Animated.View>
          ) : null}

          <Animated.View entering={FadeInDown.delay(260).duration(500)} style={{ gap: space.md }}>
            <Txt v="h2">The crew</Txt>
            <Row gap={space.lg} style={{ flexWrap: 'wrap' }}>
              {people.map((p, i) => (
                <PressableScale
                  key={p.id}
                  onPress={() => p.id !== me.id && router.push(`/user/${p.id}`)}
                  style={{ alignItems: 'center', gap: 6, width: 64 }}
                  accessibilityLabel={p.id === me.id ? 'You' : p.name}>
                  <View style={{ transform: [{ rotate: `${i % 2 ? 5 : -5}deg` }] }}>
                    <Avatar name={p.name} gradient={p.gradient} uri={p.uri} size={56} verified={p.verified} />
                  </View>
                  <Txt v="caption" numberOfLines={1}>
                    {p.id === me.id ? 'You' : p.name}
                  </Txt>
                </PressableScale>
              ))}
              {Array.from({ length: Math.min(3, a.capacity - a.participantIds.length) }).map((_, i) => (
                <View key={i} style={{ alignItems: 'center', gap: 6, width: 64 }}>
                  <View style={[styles.openSpot, { borderColor: c.textFaint }]}>
                    <Ionicons name="add" size={22} color={c.textFaint} />
                  </View>
                  <Txt v="caption" color="textFaint">
                    You?
                  </Txt>
                </View>
              ))}
            </Row>
          </Animated.View>

          {isMember && !a.cancelled ? (
            <View style={{ gap: space.sm }}>
              {canCheckIn ? (
                <Button
                  title="I'm here · Check in"
                  color="lime"
                  onPress={async () => {
                    try {
                      await checkIn(a.id);
                      tap('success');
                      toast('Checked in — reliability updated', 'success');
                    } catch (err) {
                      toast(err instanceof Error ? err.message : 'Check-in failed', 'danger');
                    }
                  }}
                />
              ) : null}
              <Row gap={space.sm}>
                <View style={{ flex: 1 }}>
                  <Button
                    title="Share with trusted"
                    variant="secondary"
                    onPress={async () => {
                      try {
                        const res = await sharePlan(a.id);
                        toast(`Shared with ${res.contactName}`, 'success');
                      } catch (err) {
                        toast(err instanceof Error ? err.message : 'Add a trusted contact in Safety first', 'danger');
                      }
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    title="SOS"
                    variant="danger"
                    onPress={() =>
                      confirm({
                        emoji: '🆘',
                        title: 'Send SOS?',
                        body: 'Your trusted contact gets an alert. Call 112 if you need emergency services.',
                        confirmLabel: 'Send SOS',
                        destructive: true,
                        onConfirm: async () => {
                          try {
                            await triggerSos({ activityId: a.id });
                            toast('Trusted contact alerted', 'danger');
                          } catch (err) {
                            toast(err instanceof Error ? err.message : 'SOS failed', 'danger');
                          }
                        },
                      })
                    }
                  />
                </View>
              </Row>
            </View>
          ) : null}

          <Row gap={space.sm} style={[styles.safety, { borderColor: c.hairline }]}>
            <Ionicons name="shield-half" size={18} color={c.textMuted} />
            <Txt v="caption" color="textMuted" style={{ flex: 1 }}>
              Meet in public, tell a friend, and keep chats in Gather until you&apos;re comfortable. Report or block anyone, anytime.
            </Txt>
          </Row>

          {a.myStatus === 'host' && !a.cancelled ? (
            <Button
              title="Cancel this plan"
              variant="danger"
              size="md"
              onPress={() =>
                confirm({
                  emoji: '🛑',
                  title: 'Cancel this plan?',
                  body: 'Everyone going gets a heads-up.',
                  confirmLabel: 'Cancel plan',
                  cancelLabel: 'Keep it',
                  destructive: true,
                  onConfirm: () => {
                    cancelActivity(a.id);
                    toast('Plan cancelled. Everyone was notified.');
                  },
                })
              }
            />
          ) : null}
          {a.myStatus === 'approved' ? (
            <Button
              title="Leave this plan"
              variant="ghost"
              size="md"
              onPress={() =>
                confirm({
                  emoji: '🥲',
                  title: 'Leave this plan?',
                  body: 'Your spot opens up for someone else.',
                  confirmLabel: 'Leave',
                  destructive: true,
                  onConfirm: () => {
                    leaveActivity(a.id);
                    toast('You left the plan.');
                  },
                })
              }
            />
          ) : null}
        </View>
      </Animated.ScrollView>

      {/* Floating top bar */}
      <View style={[styles.topBar, { paddingTop: insets.top + space.sm }]} pointerEvents="box-none">
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: c.bg, borderBottomWidth: stroke.thick, borderColor: c.ink }, barStyle]}
        />
        <IconButton name="arrow-back" label="Back" tone="glass" onPress={() => goBack()} />
        <Animated.View style={[{ flex: 1, marginHorizontal: space.md }, barStyle]}>
          <Txt v="h3" numberOfLines={1}>
            {a.title}
          </Txt>
        </Animated.View>
        <Row gap={space.sm}>
          <IconButton
            name="share-social"
            label="Share"
            tone="glass"
            onPress={() => Share.share({ message: `Come to "${a.title}" with me on Gather ✶` })}
          />
          {a.myStatus !== 'host' ? (
            <IconButton
              name="flag"
              label="Report"
              tone="glass"
              onPress={() => router.push({ pathname: '/report', params: { subject: a.title } })}
            />
          ) : null}
        </Row>
      </View>

      {/* Bottom action bar */}
      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, space.lg), backgroundColor: c.bg, borderColor: c.ink }]}>
        {primary}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  watermark: { position: 'absolute', bottom: 40, left: -20, fontFamily: fonts.display, fontSize: 64, opacity: 0.12, letterSpacing: -2 },
  sheet: {
    marginTop: -28,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: stroke.thick,
    borderBottomWidth: 0,
    padding: space.xl,
    gap: space.xl,
  },
  infoIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: ON_SWATCH,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
  },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: space.lg,
    paddingHorizontal: space.xl,
    borderTopWidth: stroke.thick,
  },
  openSpot: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 2,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  safety: { padding: space.lg, borderRadius: radius.lg, alignItems: 'flex-start', borderWidth: 2, borderStyle: 'dashed' },
});
