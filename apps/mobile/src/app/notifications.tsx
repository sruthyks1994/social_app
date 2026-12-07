import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { FlatList, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { timeAgo } from '@/lib/format';
import { useApp } from '@/store/app-store';
import { ON_SWATCH, radius, space, stroke, swatch, type SwatchName, useTheme } from '@/theme';
import type { NotificationItem } from '@/types/models';
import { EmptyState, Header, type IconName } from '@/ui/components';
import { PressableScale, Row, Screen, Txt } from '@/ui/primitives';

const ICONS: Record<NotificationItem['kind'], { icon: IconName; fill: SwatchName }> = {
  join_request: { icon: 'person-add', fill: 'pink' },
  approved: { icon: 'checkmark-circle', fill: 'lime' },
  reminder: { icon: 'alarm', fill: 'yellow' },
  message: { icon: 'chatbubble', fill: 'cyan' },
  new_activity: { icon: 'sparkles', fill: 'orange' },
  verification: { icon: 'shield-checkmark', fill: 'violet' },
};

export default function Notifications() {
  const { c } = useTheme();
  const items = useApp((s) => s.notifications);
  const markAll = useApp((s) => s.markAllNotificationsRead);
  const unread = items.filter((n) => !n.read).length;

  const open = (n: NotificationItem) => {
    if (n.conversationId) router.push(`/chat/${n.conversationId}`);
    else if (n.activityId) router.push(`/activity/${n.activityId}`);
    else if (n.kind === 'verification') router.push('/verify');
  };

  return (
    <Screen>
      <Header
        title="Notifications"
        subtitle={unread ? `${unread} NEW` : 'ALL CAUGHT UP'}
        right={
          unread ? (
            <PressableScale onPress={markAll} accessibilityRole="button">
              <Txt v="label" color="primaryText" style={{ textDecorationLine: 'underline' }}>
                Mark all read
              </Txt>
            </PressableScale>
          ) : null
        }
      />
      <FlatList
        data={items}
        keyExtractor={(n) => n.id}
        contentContainerStyle={{ padding: space.lg, gap: space.sm }}
        ListEmptyComponent={<EmptyState emoji="🔔" title="All quiet" body="We'll ping you when something happens." />}
        renderItem={({ item, index }) => {
          const meta = ICONS[item.kind];
          const resolvedLabel = item.resolved === 'approved' ? 'Approved' : item.resolved === 'declined' ? 'Declined' : null;
          return (
            <Animated.View entering={FadeInDown.delay(index * 50).duration(400)}>
              <PressableScale
                onPress={() => open(item)}
                scaleTo={0.98}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}. ${item.body}`}>
                <Row
                  gap={space.md}
                  style={{
                    padding: space.lg,
                    borderRadius: radius.xl,
                    backgroundColor: item.read ? 'transparent' : c.surface,
                    borderWidth: stroke.thin,
                    borderColor: item.read ? c.hairline : c.ink,
                    alignItems: 'flex-start',
                  }}>
                  <View
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 13,
                      backgroundColor: swatch[meta.fill],
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderWidth: 2,
                      borderColor: ON_SWATCH,
                      transform: [{ rotate: index % 2 ? '4deg' : '-4deg' }],
                    }}>
                    <Ionicons name={meta.icon} size={20} color={ON_SWATCH} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt v="h3" style={{ fontSize: 15 }}>
                      {item.title}
                    </Txt>
                    <Txt v="caption" color="textMuted">
                      {resolvedLabel ? `${resolvedLabel} · ` : ''}
                      {item.body}
                    </Txt>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Txt v="mono" color="textFaint">
                      {timeAgo(item.createdAt)}
                    </Txt>
                    {!item.read ? (
                      <View
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 5,
                          backgroundColor: swatch.pink,
                          borderWidth: 1.5,
                          borderColor: c.ink,
                        }}
                      />
                    ) : null}
                  </View>
                </Row>
              </PressableScale>
            </Animated.View>
          );
        }}
      />
    </Screen>
  );
}
