import { ScrollView, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { useApp } from '@/store/app-store';
import { confirm, toast } from '@/store/ui';
import { space } from '@/theme';
import { Avatar, Header, ListRow, Segmented, ToggleRow } from '@/ui/components';

import { Card, Divider, PressableScale, Row, Screen, Txt } from '@/ui/primitives';

function Group({ title, children, delay }: { title: string; children: React.ReactNode; delay: number }) {
  return (
    <Animated.View entering={FadeInDown.delay(delay).duration(450)} style={{ gap: space.sm }}>
      <Txt v="tag" color="textMuted" style={{ marginLeft: 4 }}>
        {title.toUpperCase()}
      </Txt>
      {children}
    </Animated.View>
  );
}

export default function Privacy() {
  const privacy = useApp((s) => s.me.privacy);
  const update = useApp((s) => s.updatePrivacy);
  const blockedIds = useApp((s) => s.blockedIds);
  const users = useApp((s) => s.users);
  const unblock = useApp((s) => s.unblockUser);
  const blocked = users.filter((u) => blockedIds.includes(u.id));
  const signOut = useApp((s) => s.signOut);

  const exportData = () =>
    confirm({
      emoji: '📦',
      title: 'Download your data?',
      body: "We'll bundle your profile, plans and messages and notify you when the file is ready (usually within 48 hours).",
      confirmLabel: 'Request export',
      onConfirm: () => toast("Export requested. We'll ping you when it's ready.", 'success'),
    });

  const deleteAccount = () =>
    confirm({
      emoji: '💀',
      title: 'Delete your account?',
      body: 'Your profile disappears right away and everything is permanently erased after 30 days. Sign back in before then to undo it.',
      confirmLabel: 'Delete account',
      destructive: true,
      onConfirm: () => {
        signOut();
        toast('Account scheduled for deletion.', 'danger');
      },
    });

  return (
    <Screen>
      <Header title="Privacy & safety" />
      <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.xxl, paddingBottom: space.huge }}>
        <Group title="Visibility" delay={0}>
          <Card padded={false}>
            <ToggleRow
              icon="compass-outline"
              title="Show me in Discover"
              subtitle="People nearby can find your profile"
              value={privacy.discoverable}
              onChange={(v) => update({ discoverable: v })}
            />
            <Divider />
            <ToggleRow
              icon="calendar-outline"
              title="Show my age"
              subtitle="Your birthdate is never shown"
              value={privacy.showAge}
              onChange={(v) => update({ showAge: v })}
            />
            <Divider />
            <ToggleRow
              icon="navigate-outline"
              title="Show approximate distance"
              subtitle="Rounded, never your exact location"
              value={privacy.showDistance}
              onChange={(v) => update({ showDistance: v })}
            />
            <Divider />
            <ToggleRow
              icon="map-outline"
              iconColor="pink"
              title="Show me on the map"
              subtitle="Rough area only (~500 m), never your exact spot"
              value={privacy.showOnMap}
              onChange={(v) => update({ showOnMap: v })}
            />
          </Card>
        </Group>

        <Group title="Who can message me" delay={80}>
          <Segmented
            value={privacy.whoCanMessage}
            onChange={(v) => update({ whoCanMessage: v })}
            options={[
              { value: 'everyone', label: 'Everyone' },
              { value: 'verified', label: 'Verified' },
              { value: 'nobody', label: 'Nobody' },
            ]}
          />
          <Txt v="caption" color="textMuted" style={{ marginLeft: 4 }}>
            People in the same activity can always message you in its group chat.
          </Txt>
        </Group>

        <Group title="Activity history" delay={140}>
          <Segmented
            value={privacy.activityHistory}
            onChange={(v) => update({ activityHistory: v })}
            options={[
              { value: 'public', label: 'Public' },
              { value: 'connections', label: 'Connections' },
              { value: 'private', label: 'Only me' },
            ]}
          />
        </Group>

        <Group title={`Blocked people · ${blocked.length}`} delay={200}>
          <Card padded={false}>
            {blocked.length === 0 ? (
              <View style={{ padding: space.lg }}>
                <Txt v="body" color="textMuted">
                  You haven&apos;t blocked anyone.
                </Txt>
              </View>
            ) : (
              blocked.map((u, i) => (
                <View key={u.id}>
                  {i ? <Divider /> : null}
                  <Row gap={space.md} style={{ padding: space.lg }}>
                    <Avatar name={u.name} gradient={u.avatarGradient} size={36} />
                    <Txt v="bodyMedium" style={{ flex: 1 }}>
                      {u.name}
                    </Txt>
                    <PressableScale
                      onPress={() => {
                        unblock(u.id);
                        toast(`${u.name} is unblocked.`);
                      }}
                      accessibilityRole="button">
                      <Txt v="label" color="primaryText" style={{ textDecorationLine: 'underline' }}>
                        Unblock
                      </Txt>
                    </PressableScale>
                  </Row>
                </View>
              ))
            )}
          </Card>
        </Group>

        <Group title="Your data" delay={260}>
          <Card padded={false}>
            <ListRow icon="download-outline" title="Download my data" subtitle="Get a copy of everything we store" onPress={exportData} />
            <Divider />
            <ListRow icon="trash-outline" title="Delete account" danger onPress={deleteAccount} />
          </Card>
        </Group>
      </ScrollView>
    </Screen>
  );
}
