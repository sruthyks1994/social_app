import { Ionicons } from '@expo/vector-icons';
import { ReactNode, useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInUp, FadeOut, FadeOutUp, SlideInDown, SlideOutDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useUi } from '@/store/ui';
import { fonts, ON_SWATCH, radius, space, stroke, swatch, useTheme } from '@/theme';

import { Button, Row, Sticker, tap, Txt } from './primitives';

/* ---------- Toast ---------- */

function ToastView() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const t = useUi((s) => s.toast);
  if (!t) return null;
  const fill = t.tone === 'success' ? swatch.lime : t.tone === 'danger' ? swatch.red : swatch.yellow;
  const icon = t.tone === 'success' ? 'checkmark-circle' : t.tone === 'danger' ? 'alert-circle' : 'sparkles';
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center' }]}>
      <Animated.View
        key={t.id}
        entering={FadeInUp.springify().damping(14)}
        exiting={FadeOutUp.duration(200)}
        accessibilityLiveRegion="polite"
        style={{ position: 'absolute', top: insets.top + space.md, maxWidth: 440, marginHorizontal: space.xl }}>
        <Sticker fill={fill} r={radius.pill} offset={4} tilt={-1.5} borderColor={ON_SWATCH} shadowColor={c.ink}>
          <Row gap={space.sm} style={{ paddingHorizontal: space.lg, paddingVertical: space.md }}>
            <Ionicons name={icon} size={20} color={ON_SWATCH} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: ON_SWATCH, flexShrink: 1 }}>{t.message}</Text>
          </Row>
        </Sticker>
      </Animated.View>
    </View>
  );
}

/* ---------- Confirm dialog ---------- */

function DialogView() {
  const { c } = useTheme();
  const d = useUi((s) => s.dialog);
  const close = useUi((s) => s.closeDialog);
  return (
    <Modal visible={!!d} transparent animationType="none" onRequestClose={close} statusBarTranslucent>
      {d ? (
        <View style={styles.center}>
          <Animated.View
            entering={FadeIn.duration(160)}
            exiting={FadeOut.duration(140)}
            style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]}>
            <Pressable style={{ flex: 1 }} onPress={close} accessibilityLabel="Dismiss" />
          </Animated.View>
          <Animated.View
            entering={ZoomIn.springify().damping(14).stiffness(260)}
            style={{ width: '100%', maxWidth: 380 }}
            accessibilityRole="alert">
            <Sticker offset={6} r={radius.xxl} tilt={-1} shadowColor={d.destructive ? swatch.red : swatch.lime}>
              <View style={{ padding: space.xxl, gap: space.sm, alignItems: 'center' }}>
                {d.emoji ? <Text style={{ fontSize: 44, lineHeight: 54 }}>{d.emoji}</Text> : null}
                <Txt v="h1" center>
                  {d.title}
                </Txt>
                {d.body ? (
                  <Txt v="body" color="textMuted" center>
                    {d.body}
                  </Txt>
                ) : null}
                <View style={{ gap: space.xs, marginTop: space.md, alignSelf: 'stretch' }}>
                  <Button
                    title={d.confirmLabel}
                    variant={d.destructive ? 'danger' : 'primary'}
                    size="md"
                    onPress={() => {
                      tap(d.destructive ? 'warning' : 'success');
                      close();
                      d.onConfirm();
                    }}
                  />
                  <Button title={d.cancelLabel ?? 'Cancel'} variant="ghost" size="md" onPress={close} />
                </View>
              </View>
            </Sticker>
          </Animated.View>
        </View>
      ) : null}
    </Modal>
  );
}

export function OverlayHost() {
  return (
    <>
      <DialogView />
      <ToastView />
    </>
  );
}

/* ---------- Bottom sheet ---------- */

export function Sheet({
  visible,
  onClose,
  title,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  // Keep the modal mounted until the exit animation finishes.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  useEffect(() => {
    if (visible) return;
    const t = setTimeout(() => setMounted(false), 260);
    return () => clearTimeout(t);
  }, [visible]);

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        {visible ? (
          <Animated.View
            entering={FadeIn.duration(200)}
            exiting={FadeOut.duration(200)}
            style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]}>
            <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
          </Animated.View>
        ) : null}
        {visible ? (
          <Animated.View
            entering={SlideInDown.springify().damping(18).stiffness(200)}
            exiting={SlideOutDown.duration(220)}
            style={[styles.sheet, { backgroundColor: c.bg, borderColor: c.ink, paddingBottom: Math.max(insets.bottom, space.lg) }]}>
            <View style={[styles.handle, { backgroundColor: c.ink }]} />
            {title ? (
              <Row style={{ justifyContent: 'space-between', marginBottom: space.lg }}>
                <Txt v="h1">{title}</Txt>
                <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close" accessibilityRole="button">
                  <View style={[styles.close, { borderColor: c.ink, backgroundColor: c.surface }]}>
                    <Ionicons name="close" size={20} color={c.text} />
                  </View>
                </Pressable>
              </Row>
            ) : null}
            {children}
          </Animated.View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: stroke.thick,
    borderBottomWidth: 0,
    paddingHorizontal: space.xl,
    paddingTop: space.sm,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    maxHeight: '88%',
  },
  handle: { width: 44, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: space.lg },
  close: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
