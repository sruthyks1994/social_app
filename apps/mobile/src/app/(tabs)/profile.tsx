import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useApp } from '@/store/app-store';
import { confirm, toast } from '@/store/ui';
import { contrastSwatch, fonts, ON_SWATCH, space, stroke, swatch, type SwatchName, TAB_BAR_SPACE, useTheme } from '@/theme';
import { VerificationBadges } from '@/ui/badges';
import { Avatar, ListRow, Segmented } from '@/ui/components';
import { Card, Chip, Divider, PressableScale, Row, Sticker, Txt } from '@/ui/primitives';

function Stat({ value, label, fill, tilt }: { value: string; label: string; fill: SwatchName; tilt: number }) {
  return (
    <Sticker fill={swatch[fill]} tilt={tilt} offset={3} r={16} borderColor={ON_SWATCH} style={{ flex: 1 }}>
      <View style={{ alignItems: 'center', paddingVertical: space.md }}>
        <Text style={{ fontFamily: fonts.display, fontSize: 24, color: ON_SWATCH }}>{value}</Text>
        <Text style={{ fontFamily: fonts.monoBold, fontSize: 10, color: ON_SWATCH, letterSpacing: 0.5 }}>{label.toUpperCase()}</Text>
      </View>
    </Sticker>
  );
}

export default function Profile() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const me = useApp((s) => s.me);
  const activities = useApp((s) => s.activities);
  const blocked = useApp((s) => s.blockedIds);
  const themePref = useApp((s) => s.themePref);
  const setThemePref = useApp((s) => s.setThemePref);
  const signOut = useApp((s) => s.signOut);

  const hosted = activities.filter((a) => a.myStatus === 'host').length;
  const going = activities.filter((a) => a.myStatus === 'approved').length;
  const age = new Date().getFullYear() - me.birthYear;
  const verifiedCount = Object.values(me.badges).filter(Boolean).length;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE }}
      showsVerticalScrollIndicator={false}>
      <View
        style={{
          height: 150 + insets.top,
          backgroundColor: swatch[contrastSwatch(me.avatarGradient)],
          borderBottomWidth: stroke.thick,
          borderColor: c.ink,
          overflow: 'hidden',
        }}>
        <Text
          style={{
            position: 'absolute',
            right: -20,
            top: insets.top - 10,
            fontFamily: fonts.display,
            fontSize: 120,
            color: ON_SWATCH,
            opacity: 0.12,
          }}>
          ✶✶
        </Text>
        <PressableScale
          onPress={() => router.push('/edit-profile')}
          style={{ position: 'absolute', right: space.lg, top: insets.top + space.sm }}
          accessibilityLabel="Edit profile">
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              backgroundColor: ON_SWATCH,
              borderRadius: 99,
              paddingHorizontal: 12,
              paddingVertical: 7,
            }}>
            <Ionicons name="pencil" size={13} color={swatch.lime} />
            <Text style={{ fontFamily: fonts.monoBold, fontSize: 11, color: '#F4F4EE' }}>EDIT</Text>
          </View>
        </PressableScale>
      </View>
      <Animated.View
        entering={FadeInDown.duration(500)}
        style={{ alignItems: 'center', marginTop: -60, paddingHorizontal: space.xl, gap: space.sm }}>
        <Animated.View entering={ZoomIn.springify().damping(10)} style={{ transform: [{ rotate: '-4deg' }] }}>
          <Avatar name={me.name} gradient={me.avatarGradient} uri={me.photoUri} size={116} verified={me.badges.photo || me.badges.id} />
        </Animated.View>
        <Txt v="display" center>
          {me.name}
          {me.privacy.showAge ? <Txt v="display" color="textMuted">{`, ${age}`}</Txt> : null}
        </Txt>
        <Row gap={4}>
          <Ionicons name="location" size={13} color={c.textMuted} />
          <Txt v="mono" color="textMuted" upper>
            {me.city}
          </Txt>
        </Row>
        {me.bio ? (
          <Txt v="body" color="textMuted" center style={{ maxWidth: 420 }}>
            {me.bio}
          </Txt>
        ) : null}
        <VerificationBadges badges={me.badges} />
      </Animated.View>

      <View style={{ paddingHorizontal: space.xl, gap: space.xl, marginTop: space.xl }}>
        <Animated.View entering={FadeInDown.delay(100).duration(500)}>
          <Row gap={space.md}>
            <Stat value={String(hosted)} label="Hosting" fill="lime" tilt={-2} />
            <Stat value={String(going)} label="Going" fill="cyan" tilt={1.5} />
            <Stat value="100%" label="Show-up" fill="pink" tilt={-1} />
          </Row>
        </Animated.View>

        {verifiedCount < 3 ? (
          <Animated.View entering={FadeInDown.delay(150).duration(500)}>
            <PressableScale onPress={() => router.push('/verify')} sink={4} accessibilityRole="button" accessibilityLabel="Get verified">
              <Card fill={swatch.violet} tilt={1}>
                <Row gap={space.md}>
                  <Text style={{ fontSize: 34 }}>🛡️</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: fonts.display, fontSize: 17, color: ON_SWATCH }}>Get the badge</Text>
                    <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: ON_SWATCH }}>Verified people get 3× more approvals.</Text>
                  </View>
                  <Ionicons name="arrow-forward-circle" size={30} color={ON_SWATCH} />
                </Row>
              </Card>
            </PressableScale>
          </Animated.View>
        ) : null}

        <Animated.View entering={FadeInDown.delay(200).duration(500)} style={{ gap: space.sm }}>
          <Txt v="tag" color="textMuted" upper>
            Into
          </Txt>
          <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
            {me.interests.map((i, idx) => (
              <Chip
                key={i}
                label={i}
                size="sm"
                selected
                color={(['lime', 'cyan', 'pink', 'yellow', 'orange', 'violet'] as const)[idx % 6]}
              />
            ))}
          </Row>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(250).duration(500)}>
          <Card padded={false}>
            <ListRow icon="create" title="Edit profile" onPress={() => router.push('/edit-profile')} />
            <Divider />
            <ListRow
              icon="shield-checkmark"
              iconColor="violet"
              title="Verification"
              value={`${verifiedCount}/3`}
              onPress={() => router.push('/verify')}
            />
            <Divider />
            <ListRow
              icon="lock-closed"
              iconColor="cyan"
              title="Privacy & safety"
              subtitle="Visibility, messaging, blocked people"
              value={blocked.length ? `${blocked.length} blocked` : undefined}
              onPress={() => router.push('/privacy')}
            />
            <Divider />
            <ListRow icon="notifications" iconColor="pink" title="Notifications" onPress={() => router.push('/notifications')} />
          </Card>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(300).duration(500)} style={{ gap: space.sm }}>
          <Txt v="tag" color="textMuted" upper>
            Appearance
          </Txt>
          <Segmented
            value={themePref}
            onChange={setThemePref}
            options={[
              { value: 'dark', label: '🌚 Acid' },
              { value: 'light', label: '🌞 Daylight' },
              { value: 'system', label: 'Auto' },
            ]}
          />
        </Animated.View>

        <Card padded={false}>
          <ListRow icon="help-buoy" iconColor="yellow" title="Safety tips" onPress={() => router.push('/safety')} />
          <Divider />
          <ListRow
            icon="log-out"
            title="Sign out"
            danger
            onPress={() =>
              confirm({
                emoji: '👋',
                title: 'Heading out?',
                body: 'This resets the demo data on this device.',
                confirmLabel: 'Sign out',
                destructive: true,
                onConfirm: () => {
                  signOut();
                  toast('Signed out. See you soon!');
                },
              })
            }
          />
        </Card>
        <Txt v="mono" color="textFaint" center>
          GATHER ✶ v1.0.0 · DEMO DATA
        </Txt>
      </View>
    </ScrollView>
  );
}
