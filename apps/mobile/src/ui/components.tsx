import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';

import { router } from 'expo-router';

import { goBack } from '@/lib/nav';
import { useApp } from '@/store/app-store';
import { ReactNode, useState } from 'react';
import { StyleSheet, Switch, Text, TextInput, type TextInputProps, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, withSpring } from 'react-native-reanimated';

import { initials } from '@/lib/format';
import { fonts, ON_SWATCH, radius, space, stroke, swatch, type SwatchName, useTheme } from '@/theme';

import { PressableScale, Row, Sticker, tap, Txt } from './primitives';

export type IconName = keyof typeof Ionicons.glyphMap;

/* ---------- Avatar ---------- */

export function Avatar({
  name,
  gradient,
  size = 44,
  verified,
  ring,
  uri,
}: {
  name: string;
  gradient: SwatchName;
  size?: number;
  verified?: boolean;
  ring?: string;
  uri?: string;
}) {
  const { c } = useTheme();
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: swatch[gradient] ?? swatch.lime,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: size >= 40 ? stroke.thick : 2,
          borderColor: ring ?? c.ink,
          overflow: 'hidden',
        }}>
        {uri ? (
          <Image source={{ uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={200} />
        ) : (
          <Text style={{ color: ON_SWATCH, fontFamily: fonts.display, fontSize: size * 0.36 }}>{initials(name || '?')}</Text>
        )}
      </View>
      {verified ? (
        <View
          style={[
            styles.verified,
            {
              backgroundColor: swatch.lime,
              borderColor: c.ink,
              width: Math.max(16, size * 0.34),
              height: Math.max(16, size * 0.34),
              borderRadius: size,
            },
          ]}
          accessibilityLabel="Verified">
          <Ionicons name="checkmark" size={Math.max(10, size * 0.22)} color={ON_SWATCH} />
        </View>
      ) : null}
    </View>
  );
}

export function AvatarStack({
  people,
  max = 4,
  size = 28,
}: {
  people: { name: string; gradient: SwatchName; uri?: string }[];
  max?: number;
  size?: number;
}) {
  const { c } = useTheme();
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <Row gap={0}>
      {shown.map((p, i) => (
        <View key={i} style={{ marginLeft: i === 0 ? 0 : -size * 0.3 }}>
          <Avatar name={p.name} gradient={p.gradient} size={size} uri={p.uri} />
        </View>
      ))}
      {extra > 0 ? (
        <View
          style={[
            styles.more,
            { width: size, height: size, borderRadius: size / 2, marginLeft: -size * 0.3, backgroundColor: c.ink, borderColor: c.ink },
          ]}>
          <Text style={{ fontFamily: fonts.monoBold, fontSize: 10, color: c.bg }}>+{extra}</Text>
        </View>
      ) : null}
    </Row>
  );
}

/* ---------- Icon button ---------- */

export function IconButton({
  name,
  onPress,
  badge,
  tone = 'surface',
  size = 44,
  color,
  label,
}: {
  name: IconName;
  onPress?: () => void;
  badge?: number;
  tone?: 'surface' | 'glass' | 'plain' | 'lime';
  size?: number;
  color?: string;
  label?: string;
}) {
  const { c } = useTheme();
  const bg = tone === 'surface' ? c.surface : tone === 'glass' ? ON_SWATCH : tone === 'lime' ? swatch.lime : 'transparent';
  const fg = color ?? (tone === 'glass' ? '#F4F4EE' : tone === 'lime' ? ON_SWATCH : c.text);
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.88}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label ?? name.replace(/-outline$/, '').replace(/-/g, ' ')}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: tone === 'plain' ? 0 : stroke.thin,
        borderColor: tone === 'glass' ? ON_SWATCH : c.ink,
      }}>
      <Ionicons name={name} size={size * 0.46} color={fg} />
      {badge ? (
        <View style={[styles.badge, { backgroundColor: swatch.pink, borderColor: c.ink }]}>
          <Text style={{ color: ON_SWATCH, fontFamily: fonts.monoBold, fontSize: 10 }}>{badge > 9 ? '9+' : badge}</Text>
        </View>
      ) : null}
    </PressableScale>
  );
}

/* ---------- Header with back button ---------- */

export function Header({ title, right, subtitle }: { title?: string; subtitle?: string; right?: ReactNode }) {
  return (
    <Row style={{ paddingHorizontal: space.lg, paddingVertical: space.sm, minHeight: 60 }} gap={space.md}>
      <IconButton name="arrow-back" label="Back" onPress={goBack} />
      <View style={{ flex: 1 }}>
        {title ? (
          <Txt v="h2" numberOfLines={1}>
            {title}
          </Txt>
        ) : null}
        {subtitle ? (
          <Txt v="mono" color="textMuted" numberOfLines={1}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {right}
    </Row>
  );
}

/* ---------- Section header ---------- */

export function SectionHeader({
  title,
  action,
  onAction,
  count,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
  count?: number;
}) {
  const { c } = useTheme();
  return (
    <Row style={{ justifyContent: 'space-between', paddingHorizontal: space.xl, marginBottom: space.md }}>
      <Row gap={space.sm}>
        <Txt v="h2">{title}</Txt>
        {count != null ? (
          <View style={{ backgroundColor: c.ink, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 }}>
            <Text style={{ fontFamily: fonts.monoBold, fontSize: 11, color: c.bg }}>{count}</Text>
          </View>
        ) : null}
      </Row>
      {action ? (
        <PressableScale onPress={onAction} haptic={false} accessibilityRole="button">
          <Txt v="label" color="primaryText" style={{ textDecorationLine: 'underline' }}>
            {action}
          </Txt>
        </PressableScale>
      ) : null}
    </Row>
  );
}

/* ---------- Input ---------- */

export function Input({ label, icon, style, multiline, ...rest }: TextInputProps & { label?: string; icon?: IconName }) {
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: space.xs }}>
      {label ? (
        <Txt v="tag" color="textMuted" upper style={{ marginLeft: 4 }}>
          {label}
        </Txt>
      ) : null}
      <Sticker
        offset={focused ? 4 : 0}
        r={radius.lg}
        shadowColor={swatch.lime}
        borderColor={focused ? c.ink : c.hairline}
        style={{ marginRight: 4, marginBottom: 4 }}>
        <Row
          gap={space.sm}
          style={{
            paddingHorizontal: space.lg,
            minHeight: multiline ? 110 : 52,
            alignItems: multiline ? 'flex-start' : 'center',
            paddingVertical: multiline ? space.md : 0,
          }}>
          {icon ? <Ionicons name={icon} size={18} color={focused ? c.text : c.textFaint} /> : null}
          <TextInput
            placeholderTextColor={c.textFaint}
            selectionColor={c.primaryText}
            onFocus={(e) => {
              setFocused(true);
              rest.onFocus?.(e);
            }}
            onBlur={(e) => {
              setFocused(false);
              rest.onBlur?.(e);
            }}
            multiline={multiline}
            style={[
              {
                flex: 1,
                minWidth: 0,
                color: c.text,
                fontFamily: fonts.medium,
                fontSize: 16,
                paddingVertical: multiline ? 0 : 13,
                textAlignVertical: multiline ? 'top' : 'center',
                minHeight: multiline ? 86 : undefined,
              },
              { outlineStyle: 'none' } as object,
              style,
            ]}
            {...rest}
          />
        </Row>
      </Sticker>
    </View>
  );
}

/* ---------- Settings rows ---------- */

export function ListRow({
  icon,
  iconColor = 'lime',
  title,
  subtitle,
  value,
  onPress,
  right,
  danger,
}: {
  icon: IconName;
  iconColor?: SwatchName;
  title: string;
  subtitle?: string;
  value?: string;
  onPress?: () => void;
  right?: ReactNode;
  danger?: boolean;
}) {
  const { c } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      disabled={!onPress}
      scaleTo={0.985}
      haptic={!!onPress}
      accessibilityRole={onPress ? 'button' : undefined}>
      <Row gap={space.md} style={{ paddingVertical: space.md, paddingHorizontal: space.lg }}>
        <View style={[styles.rowIcon, { backgroundColor: danger ? swatch.red : swatch[iconColor], borderColor: ON_SWATCH }]}>
          <Ionicons name={icon} size={18} color={ON_SWATCH} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt v="label" color={danger ? 'danger' : 'text'} style={{ fontSize: 15 }}>
            {title}
          </Txt>
          {subtitle ? (
            <Txt v="caption" color="textMuted">
              {subtitle}
            </Txt>
          ) : null}
        </View>
        {value ? (
          <Txt v="mono" color="textMuted">
            {value}
          </Txt>
        ) : null}
        {right ?? (onPress ? <Ionicons name="arrow-forward" size={18} color={c.textFaint} /> : null)}
      </Row>
    </PressableScale>
  );
}

export function ToggleRow({
  icon,
  iconColor,
  title,
  subtitle,
  value,
  onChange,
}: {
  icon: IconName;
  iconColor?: SwatchName;
  title: string;
  subtitle?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  const { c } = useTheme();
  return (
    <ListRow
      icon={icon}
      iconColor={iconColor}
      title={title}
      subtitle={subtitle}
      right={
        <Switch
          value={value}
          onValueChange={(v) => {
            tap();
            onChange(v);
          }}
          trackColor={{ true: swatch.lime, false: c.surfaceAlt }}
          thumbColor={value ? ON_SWATCH : c.textMuted}
          {...({ activeThumbColor: ON_SWATCH } as object)}
        />
      }
    />
  );
}

/* ---------- Segmented control (animated sticker thumb) ---------- */

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const [w, setW] = useState(0);
  const idx = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const segW = w / options.length;
  const thumb = useAnimatedStyle(
    () => ({ transform: [{ translateX: withSpring(idx * segW, { damping: 20, stiffness: 280 }) }] }),
    [idx, segW],
  );
  return (
    <View
      onLayout={(e) => setW(e.nativeEvent.layout.width - 8 - stroke.thin * 2)}
      style={[
        {
          flexDirection: 'row',
          backgroundColor: c.surface,
          borderRadius: radius.pill,
          padding: 4,
          borderWidth: stroke.thin,
          borderColor: c.ink,
        },
        style,
      ]}
      accessibilityRole="tablist">
      {w > 0 ? (
        <Animated.View
          style={[
            {
              position: 'absolute',
              top: 3,
              left: 3,
              bottom: 3,
              width: segW,
              borderRadius: radius.pill,
              backgroundColor: swatch.lime,
              borderWidth: 1.5,
              borderColor: ON_SWATCH,
            },
            thumb,
          ]}
        />
      ) : null}
      {options.map((o) => (
        <PressableScale
          key={o.value}
          onPress={() => onChange(o.value)}
          style={{ flex: 1, paddingVertical: 9, alignItems: 'center' }}
          scaleTo={0.94}
          accessibilityRole="tab"
          accessibilityState={{ selected: o.value === value }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: o.value === value ? ON_SWATCH : c.textMuted }}>{o.label}</Text>
        </PressableScale>
      ))}
    </View>
  );
}

/* ---------- Empty state ---------- */

export function EmptyState({ emoji, title, body, action }: { emoji: string; title: string; body: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.huge, paddingHorizontal: space.xxxl, gap: space.sm }}>
      <Sticker fill={swatch.yellow} tilt={-6} r={22} style={{ marginBottom: space.md }}>
        <View style={{ width: 76, height: 76, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 38 }}>{emoji}</Text>
        </View>
      </Sticker>
      <Txt v="h1" center>
        {title}
      </Txt>
      <Txt v="body" color="textMuted" center>
        {body}
      </Txt>
      {action ? <View style={{ marginTop: space.md }}>{action}</View> : null}
    </View>
  );
}

/* ---------- Stepper ---------- */

export function Stepper({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <Row gap={space.md}>
      <IconButton name="remove" label="Decrease" size={38} onPress={() => onChange(Math.max(min, value - 1))} />
      <Txt v="h1" style={{ minWidth: 34, textAlign: 'center' }}>
        {value}
      </Txt>
      <IconButton name="add" label="Increase" tone="lime" size={38} onPress={() => onChange(Math.min(max, value + 1))} />
    </Row>
  );
}

const styles = StyleSheet.create({
  verified: { position: 'absolute', right: -3, bottom: -3, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  more: { alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 19,
    height: 19,
    borderRadius: 10,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  rowIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
});

/** Your avatar in screen headers — the way into your profile. */
export function ProfileButton({ size = 40 }: { size?: number }) {
  const me = useApp((s) => s.me);
  return (
    <PressableScale onPress={() => router.navigate('/profile')} accessibilityRole="button" accessibilityLabel="Your profile">
      <Avatar name={me.name} gradient={me.avatarGradient} uri={me.photoUri} size={size} verified={me.badges.photo || me.badges.id} />
    </PressableScale>
  );
}
