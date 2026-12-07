import { goBack } from '@/lib/nav';
import { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import Animated, { FadeInDown, useAnimatedStyle, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ON_SWATCH, space, swatch, useTheme } from '@/theme';

import { IconButton } from './components';
import { Button, Row, Screen, Txt } from './primitives';

function Segment({ on }: { on: boolean }) {
  const { c } = useTheme();
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleX: withSpring(on ? 1 : 0, { damping: 16 }) }] }), [on]);
  return (
    <View
      style={{ flex: 1, height: 10, borderRadius: 5, borderWidth: 2, borderColor: c.ink, overflow: 'hidden', backgroundColor: c.surface }}>
      <Animated.View style={[{ flex: 1, backgroundColor: swatch.lime, transformOrigin: 'left' }, fill]} />
    </View>
  );
}

export function AuthStep({
  step,
  total = 4,
  title,
  subtitle,
  children,
  cta,
  onNext,
  disabled,
  loading,
}: {
  step: number;
  total?: number;
  title: string;
  subtitle: string;
  children: ReactNode;
  cta: string;
  onNext: () => void;
  disabled?: boolean;
  loading?: boolean;
}) {
  const insets = useSafeAreaInsets();

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Row style={{ paddingHorizontal: space.lg, paddingTop: space.sm }} gap={space.md}>
          <IconButton name="arrow-back" label="Back" onPress={() => goBack()} />
          <Row gap={6} style={{ flex: 1 }}>
            {Array.from({ length: total }).map((_, i) => (
              <Segment key={i} on={i < step} />
            ))}
          </Row>
          <View
            style={{
              backgroundColor: swatch.lime,
              borderRadius: 6,
              paddingHorizontal: 6,
              paddingVertical: 2,
              borderWidth: 1.5,
              borderColor: ON_SWATCH,
            }}>
            <Txt v="tag" color={ON_SWATCH}>
              {step}/{total}
            </Txt>
          </View>
        </Row>
        <ScrollView contentContainerStyle={{ padding: space.xxl, gap: space.xxl }} keyboardShouldPersistTaps="handled">
          <Animated.View entering={FadeInDown.duration(500).springify()} style={{ gap: space.sm }}>
            <Txt v="display">{title}</Txt>
            <Txt v="body" color="textMuted">
              {subtitle}
            </Txt>
          </Animated.View>
          <Animated.View entering={FadeInDown.delay(120).duration(500).springify()}>{children}</Animated.View>
        </ScrollView>
        <View style={{ paddingHorizontal: space.xxl, paddingBottom: Math.max(insets.bottom, space.lg), paddingTop: space.sm }}>
          <Button title={cta} onPress={onNext} disabled={disabled} loading={loading} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}
