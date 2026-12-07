import * as Haptics from 'expo-haptics';
import { ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  type PressableProps,
  StyleSheet,
  Text,
  type TextProps,
  type TextStyle,
  View,
  type ViewStyle,
  type StyleProp,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { ON_SWATCH, radius, space, stroke, swatch, type, type Palette, type SwatchName, type TypeVariant, useTheme } from '@/theme';

/* ---------- Text ---------- */

type TxtProps = TextProps & { v?: TypeVariant; color?: keyof Palette | string; center?: boolean; upper?: boolean };

export function Txt({ v = 'body', color = 'text', center, upper, style, ...rest }: TxtProps) {
  const { c } = useTheme();
  const resolved = (c as Record<string, string>)[color] ?? color;
  return (
    <Text
      style={[type[v] as TextStyle, { color: resolved }, center && { textAlign: 'center' }, upper && { textTransform: 'uppercase' }, style]}
      {...rest}
    />
  );
}

/* ---------- Screen ---------- */

export function Screen({ children, edges = ['top'], style }: { children: ReactNode; edges?: Edge[]; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return (
    <SafeAreaView edges={edges} style={[{ flex: 1, backgroundColor: c.bg }, style]}>
      {children}
    </SafeAreaView>
  );
}

/* ---------- Haptics ---------- */

export function tap(kind: 'light' | 'medium' | 'success' | 'warning' = 'light') {
  if (Platform.OS === 'web') return;
  if (kind === 'success') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  else if (kind === 'warning') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  else Haptics.impactAsync(kind === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
}

/* ---------- Sticker: outlined block with a hard offset shadow ---------- */

type StickerProps = {
  children: ReactNode;
  /** Fill color. Defaults to the surface color. */
  fill?: string;
  /** Hard shadow offset in px; 0 disables it. */
  offset?: number;
  /** Rotation in degrees for the playful tilt. */
  tilt?: number;
  r?: number;
  shadowColor?: string;
  borderColor?: string;
  style?: StyleProp<ViewStyle>;
  innerStyle?: StyleProp<ViewStyle>;
};

export function Sticker({
  children,
  fill,
  offset = 4,
  tilt = 0,
  r = radius.xl,
  shadowColor,
  borderColor,
  style,
  innerStyle,
}: StickerProps) {
  const { c } = useTheme();
  return (
    <View style={[{ transform: tilt ? [{ rotate: `${tilt}deg` }] : undefined, marginRight: offset, marginBottom: offset }, style]}>
      {offset ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: r, backgroundColor: shadowColor ?? c.ink, transform: [{ translateX: offset }, { translateY: offset }] },
          ]}
        />
      ) : null}
      <View
        style={[
          {
            borderRadius: r,
            borderWidth: stroke.thick,
            borderColor: borderColor ?? c.ink,
            backgroundColor: fill ?? c.surface,
            overflow: 'hidden',
          },
          innerStyle,
        ]}>
        {children}
      </View>
    </View>
  );
}

/* ---------- PressableScale: springy press feedback used everywhere ---------- */

type PressableScaleProps = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
  haptic?: boolean;
  /** Press "into" the shadow instead of scaling (for stickers). */
  sink?: number;
  children?: ReactNode;
};

export function PressableScale({
  style,
  scaleTo = 0.97,
  haptic = true,
  sink = 0,
  onPress,
  onPressIn,
  onPressOut,
  children,
  ...rest
}: PressableScaleProps) {
  const p = useSharedValue(0);
  const anim = useAnimatedStyle(() =>
    sink
      ? { transform: [{ translateX: p.value * sink }, { translateY: p.value * sink }] }
      : { transform: [{ scale: 1 - p.value * (1 - scaleTo) }] },
  );
  // Layout props (flex sizing, self-alignment, outer margins) belong on the Pressable so the
  // component sizes correctly inside rows; visual props stay on the animated inner view.
  const {
    flex,
    flexGrow,
    flexShrink,
    flexBasis,
    alignSelf,
    margin,
    marginHorizontal,
    marginVertical,
    marginLeft,
    marginRight,
    marginTop,
    marginBottom,
    ...inner
  } = StyleSheet.flatten(style) ?? {};
  const outer = {
    flex,
    flexGrow,
    flexShrink,
    flexBasis,
    alignSelf,
    margin,
    marginHorizontal,
    marginVertical,
    marginLeft,
    marginRight,
    marginTop,
    marginBottom,
  };
  const grows = flex != null || flexGrow != null;
  return (
    <Pressable
      {...rest}
      style={outer}
      onPressIn={(e) => {
        p.set(withSpring(1, { damping: 20, stiffness: 500 }));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        p.set(withSpring(0, { damping: 12, stiffness: 320 }));
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptic) tap();
        onPress?.(e);
      }}>
      <Animated.View style={[inner, grows && { flexGrow: 1 }, anim]}>{children}</Animated.View>
    </Pressable>
  );
}

/* ---------- Button ---------- */

type ButtonProps = {
  title: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'md' | 'lg';
  icon?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Fill for the primary variant. */
  color?: SwatchName;
  accessibilityLabel?: string;
};

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'lg',
  icon,
  loading,
  disabled,
  style,
  color = 'lime',
  accessibilityLabel,
}: ButtonProps) {
  const { c } = useTheme();
  const height = size === 'lg' ? 56 : 46;
  const inactive = disabled || loading;

  if (variant === 'ghost') {
    return (
      <PressableScale
        disabled={inactive}
        onPress={onPress}
        style={[{ height, alignItems: 'center', justifyContent: 'center' }, style]}
        accessibilityRole="button">
        <Txt v="label" color={c.textMuted} style={{ textDecorationLine: 'underline' }}>
          {title}
        </Txt>
      </PressableScale>
    );
  }

  const fill = variant === 'primary' ? swatch[color] : variant === 'danger' ? c.danger : c.surface;
  const fg = variant === 'secondary' ? c.text : ON_SWATCH;
  const offset = inactive ? 0 : size === 'lg' ? 4 : 3;

  return (
    <PressableScale
      disabled={inactive}
      onPress={onPress}
      sink={offset}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!inactive }}
      style={[{ opacity: disabled ? 0.4 : 1 }, style]}>
      <Sticker fill={fill} offset={offset} r={radius.pill}>
        <View style={[styles.btnInner, { height: height - stroke.thick * 2 }]}>
          {loading ? (
            <ActivityIndicator color={fg} />
          ) : (
            <>
              {icon}
              <Text
                style={{
                  fontFamily: size === 'lg' ? 'ArchivoBlack_400Regular' : 'SpaceGrotesk_700Bold',
                  fontSize: size === 'lg' ? 16 : 14,
                  color: fg,
                  letterSpacing: size === 'lg' ? 0.2 : 0,
                }}>
                {title}
              </Text>
            </>
          )}
        </View>
      </Sticker>
    </PressableScale>
  );
}

/* ---------- Card ---------- */

export function Card({
  children,
  style,
  padded = true,
  fill,
  offset = 4,
  tilt = 0,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  fill?: string;
  offset?: number;
  tilt?: number;
}) {
  return (
    <Sticker fill={fill} offset={offset} tilt={tilt} style={style} innerStyle={padded && { padding: space.lg }}>
      {children}
    </Sticker>
  );
}

/* ---------- Chip ---------- */

export function Chip({
  label,
  selected,
  onPress,
  emoji,
  size = 'md',
  color = 'lime',
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  emoji?: string;
  size?: 'sm' | 'md';
  color?: SwatchName;
}) {
  const { c } = useTheme();
  const sm = size === 'sm';
  return (
    <PressableScale
      onPress={onPress}
      disabled={!onPress}
      scaleTo={0.92}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}>
      <View
        style={[
          styles.chip,
          sm && { paddingVertical: 5, paddingHorizontal: 11 },
          { backgroundColor: selected ? swatch[color] : c.surface, borderColor: selected ? ON_SWATCH : c.hairline },
          selected && { borderColor: c.ink },
        ]}>
        {emoji ? <Text style={{ fontSize: sm ? 13 : 15 }}>{emoji}</Text> : null}
        <Text style={{ fontFamily: 'SpaceGrotesk_700Bold', fontSize: sm ? 13 : 14, color: selected ? ON_SWATCH : c.text }}>{label}</Text>
      </View>
    </PressableScale>
  );
}

/* ---------- Tag: mono sticker label ---------- */

export function Pill({
  label,
  tone = 'neutral',
  icon,
  tilt = 0,
}: {
  label: string;
  tone?: 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'ink' | SwatchName;
  icon?: ReactNode;
  tilt?: number;
}) {
  const { c } = useTheme();
  const map: Record<string, [string, string]> = {
    neutral: [c.surfaceAlt, c.text],
    primary: [swatch.lime, ON_SWATCH],
    success: [swatch.mint, ON_SWATCH],
    warning: [swatch.yellow, ON_SWATCH],
    danger: [swatch.red, ON_SWATCH],
    ink: [c.ink, c.bg],
  };
  const [bg, fg] = map[tone] ?? [swatch[tone as SwatchName], ON_SWATCH];
  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: bg,
          borderColor: tone === 'neutral' ? c.hairline : ON_SWATCH,
          transform: tilt ? [{ rotate: `${tilt}deg` }] : undefined,
        },
      ]}>
      {icon}
      <Text style={[type.tag as TextStyle, { color: fg, textTransform: 'uppercase' }]}>{label}</Text>
    </View>
  );
}

/* ---------- Divider & row ---------- */

export function Divider({ inset = 0 }: { inset?: number }) {
  const { c } = useTheme();
  return <View style={{ height: 1.5, backgroundColor: c.hairline, marginLeft: inset }} />;
}

export function Row({ children, gap = space.sm, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  btnInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.xxl },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 15,
    borderRadius: radius.pill,
    borderWidth: stroke.thin,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: 7,
    borderRadius: 6,
    borderWidth: 1.5,
    alignSelf: 'flex-start',
  },
});
