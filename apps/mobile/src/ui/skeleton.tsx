import { useEffect } from 'react';
import { View, type DimensionValue } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { radius, space, useTheme } from '@/theme';

/** Pulsing placeholder block. */
export function Bone({ w, h, r = 8 }: { w: DimensionValue; h: number; r?: number }) {
  const { c } = useTheme();
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withRepeat(withTiming(1, { duration: 800, easing: Easing.inOut(Easing.quad) }), -1, true));
  }, [t]);
  const style = useAnimatedStyle(() => ({ opacity: 0.45 + t.value * 0.45 }));
  return <Animated.View style={[{ width: w, height: h, borderRadius: r, backgroundColor: c.surfaceAlt }, style]} />;
}

export function ActivityRowSkeleton() {
  const { c } = useTheme();
  return (
    <View
      style={{
        marginHorizontal: space.xl,
        flexDirection: 'row',
        gap: space.md,
        padding: space.md,
        borderRadius: radius.xl,
        borderWidth: 2,
        borderColor: c.hairline,
      }}
      accessibilityLabel="Loading">
      <Bone w={78} h={96} r={radius.md} />
      <View style={{ flex: 1, gap: 8, justifyContent: 'center' }}>
        <Bone w="40%" h={10} />
        <Bone w="85%" h={16} />
        <Bone w="60%" h={10} />
        <Bone w="35%" h={20} r={10} />
      </View>
    </View>
  );
}

export function FeatureCardSkeleton() {
  const { c } = useTheme();
  return (
    <View style={{ width: 264, borderRadius: radius.xxl, borderWidth: 2, borderColor: c.hairline, overflow: 'hidden' }}>
      <Bone w="100%" h={140} r={0} />
      <View style={{ padding: space.lg, gap: 8 }}>
        <Bone w="75%" h={18} />
        <Bone w="50%" h={10} />
        <Bone w="40%" h={24} r={12} />
      </View>
    </View>
  );
}
