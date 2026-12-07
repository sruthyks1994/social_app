import { router } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  ZoomIn,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fonts, ON_SWATCH, space, swatch, type SwatchName } from '@/theme';
import { Button, Row, Sticker } from '@/ui/primitives';

const STICKERS: { emoji: string; x: number; y: number; size: number; tilt: number; fill: SwatchName; delay: number }[] = [
  { emoji: '🏸', x: 0.04, y: 0.06, size: 78, tilt: -12, fill: 'cyan', delay: 0 },
  { emoji: '☕', x: 0.6, y: 0.02, size: 66, tilt: 10, fill: 'pink', delay: 150 },
  { emoji: '⛰️', x: 0.34, y: 0.27, size: 96, tilt: -4, fill: 'lime', delay: 300 },
  { emoji: '🎲', x: 0.02, y: 0.46, size: 64, tilt: 14, fill: 'yellow', delay: 450 },
  { emoji: '🎸', x: 0.7, y: 0.36, size: 72, tilt: -14, fill: 'violet', delay: 600 },
  { emoji: '🍜', x: 0.62, y: 0.68, size: 62, tilt: 8, fill: 'orange', delay: 750 },
];

const INK = '#F4F4EE';

function FloatingSticker({ emoji, x, y, size, tilt, fill, delay, w, h }: (typeof STICKERS)[number] & { w: number; h: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(
      withDelay(
        delay,
        withRepeat(
          withSequence(
            withTiming(1, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
            withTiming(0, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
          ),
          -1,
        ),
      ),
    );
  }, [delay, t]);
  const bob = useAnimatedStyle(() => ({ transform: [{ translateY: -8 + t.value * 16 }, { rotate: `${tilt - 3 + t.value * 6}deg` }] }));
  return (
    <Animated.View entering={ZoomIn.delay(delay).springify().damping(10)} style={{ position: 'absolute', left: x * w, top: y * h }}>
      <Animated.View style={bob}>
        <Sticker fill={swatch[fill]} r={size * 0.3} offset={5} borderColor={ON_SWATCH} shadowColor={INK}>
          <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: size * 0.48 }}>{emoji}</Text>
          </View>
        </Sticker>
      </Animated.View>
    </Animated.View>
  );
}

export default function Welcome() {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const stageH = height * 0.44;
  const stageW = Math.min(width, 520) - 40;

  return (
    <View style={{ flex: 1, backgroundColor: '#0A0A0A' }}>
      <View style={{ height: stageH, marginTop: insets.top + space.lg, marginHorizontal: 20 }}>
        {STICKERS.map((s) => (
          <FloatingSticker key={s.emoji} {...s} w={stageW} h={stageH} />
        ))}
      </View>
      <View
        style={{
          flex: 1,
          justifyContent: 'flex-end',
          paddingHorizontal: space.xxl,
          paddingBottom: insets.bottom + space.xl,
          gap: space.xl,
        }}>
        <Animated.View entering={FadeInDown.delay(200).duration(600).springify()} style={{ gap: space.md }}>
          <Row gap={space.sm}>
            <Text style={{ fontFamily: fonts.display, fontSize: 18, color: INK }}>gather</Text>
            <Text style={{ fontFamily: fonts.display, fontSize: 18, color: swatch.lime }}>✶</Text>
          </Row>
          <Text style={styles.headline}>
            Find your{'\n'}
            <Text style={styles.highlight}> people. </Text>
            {'\n'}Do real things.
          </Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: '#A3A39A' }}>
            Treks, board games, chai and chaos — with verified humans near you.
          </Text>
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(400).duration(600).springify()} style={{ gap: space.md }}>
          <Button title="Let's go  →" onPress={() => router.push('/phone')} />
          <Text style={{ fontFamily: fonts.mono, fontSize: 11, color: '#66665F', textAlign: 'center', letterSpacing: 0.4 }}>
            YOUR NUMBER + EXACT LOCATION STAY PRIVATE
          </Text>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  headline: { fontFamily: fonts.display, fontSize: 42, lineHeight: 50, letterSpacing: -1.5, color: INK },
  highlight: { backgroundColor: swatch.lime, color: ON_SWATCH },
});
