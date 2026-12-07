import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useApp } from '@/store/app-store';
import { fonts, ON_SWATCH, radius, swatch, useTheme } from '@/theme';
import type { IconName } from '@/ui/components';
import { PressableScale, Sticker, tap } from '@/ui/primitives';

const TABS: Record<string, { label: string; icon: IconName; active: IconName }> = {
  index: { label: 'Discover', icon: 'planet-outline', active: 'planet' },
  map: { label: 'Map', icon: 'map-outline', active: 'map' },
  plans: { label: 'Plans', icon: 'calendar-clear-outline', active: 'calendar-clear' },
  chats: { label: 'Chats', icon: 'chatbubbles-outline', active: 'chatbubbles' },
  profile: { label: 'You', icon: 'happy-outline', active: 'happy' },
};

function TabItem({ focused, name, onPress, badge }: { focused: boolean; name: string; onPress: () => void; badge?: number }) {
  const { c } = useTheme();
  const meta = TABS[name]!;
  const pop = useAnimatedStyle(
    () => ({ transform: [{ scale: withSpring(focused ? 1 : 0.6, { damping: 12 }) }], opacity: withSpring(focused ? 1 : 0) }),
    [focused],
  );
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.86}
      style={styles.item}
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={meta.label}>
      <View style={{ alignItems: 'center', justifyContent: 'center', width: 52, height: 34 }}>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: swatch.lime, borderRadius: radius.pill, borderWidth: 2, borderColor: ON_SWATCH },
            pop,
          ]}
        />
        <Ionicons name={focused ? meta.active : meta.icon} size={22} color={focused ? ON_SWATCH : c.textMuted} />
        {badge ? <View style={[styles.badge, { backgroundColor: swatch.pink, borderColor: c.surface }]} /> : null}
      </View>
      <Text style={{ fontFamily: fonts.monoBold, fontSize: 10, letterSpacing: 0.4, color: focused ? c.text : c.textMuted }}>
        {meta.label.toUpperCase()}
      </Text>
    </PressableScale>
  );
}

function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const unread = useApp((s) => s.conversations.reduce((n, x) => n + x.unread, 0));

  // Profile lives behind the avatar in screen headers, so it is not a tab button.
  const items = state.routes.flatMap((route, index) => {
    if (route.name === 'profile') return [];
    const focused = state.index === index;
    return (
      <TabItem
        key={route.key}
        name={route.name}
        focused={focused}
        onPress={() => !focused && navigateToTab(route.key)}
        badge={route.name === 'chats' ? unread : undefined}
      />
    );
  });

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 12) }]} pointerEvents="box-none">
      <Sticker r={radius.xxl} offset={4} style={{ width: '100%', maxWidth: 520 }}>
        <View style={styles.row}>
          {items.slice(0, 2)}
          <PressableScale
            accessibilityLabel="Create activity"
            accessibilityRole="button"
            onPress={() => {
              tap('medium');
              router.push('/create');
            }}
            haptic={false}
            sink={3}
            style={{ marginHorizontal: 4 }}>
            <Sticker fill={swatch.lime} r={18} offset={3} tilt={-6} borderColor={ON_SWATCH}>
              <View style={styles.fab}>
                <Ionicons name="add" size={32} color={ON_SWATCH} />
              </View>
            </Sticker>
          </PressableScale>
          {items.slice(2)}
        </View>
      </Sticker>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="map" />
      <Tabs.Screen name="plans" />
      <Tabs.Screen name="chats" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', height: 72, paddingHorizontal: 4 },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, height: 72 },
  badge: { position: 'absolute', top: 2, right: 8, width: 11, height: 11, borderRadius: 6, borderWidth: 2 },
  fab: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
});
