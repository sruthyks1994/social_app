import { goBack } from '@/lib/nav';
import { useEffect, useState } from 'react';
import { Linking, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '@/lib/api';
import { useApp } from '@/store/app-store';
import { confirm, toast } from '@/store/ui';
import { fonts, ON_SWATCH, radius, space, swatch, type SwatchName, useTheme } from '@/theme';
import { IconButton } from '@/ui/components';
import { Button, Row, Sticker, Txt } from '@/ui/primitives';

const TIPS: { emoji: string; fill: SwatchName; title: string; body: string }[] = [
  { emoji: '☀️', fill: 'yellow', title: 'Meet in public', body: 'Cafés, parks, busy spots. Never a private address for a first meet.' },
  { emoji: '📍', fill: 'cyan', title: 'Tell a friend', body: 'Share the plan with your trusted contact before you go — one tap from any plan.' },
  {
    emoji: '💬',
    fill: 'lime',
    title: 'Keep chats in Gather',
    body: 'Your number stays hidden. Move off-app only when you truly trust someone.',
  },
  { emoji: '🚗', fill: 'pink', title: 'Own your ride', body: 'Get there and back on your own terms. You can leave any time.' },
  {
    emoji: '🚩',
    fill: 'orange',
    title: 'Trust your gut',
    body: 'Something feels off? Leave, then report or block — they will not be told who.',
  },
];

export default function Safety() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const trusted = useApp((s) => s.trustedContact);
  const loadTrustedContact = useApp((s) => s.loadTrustedContact);
  const setTrustedContact = useApp((s) => s.setTrustedContact);
  const clearTrustedContact = useApp((s) => s.clearTrustedContact);
  const triggerSos = useApp((s) => s.triggerSos);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void loadTrustedContact().catch(() => undefined);
  }, [loadTrustedContact]);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Row
        style={{
          paddingTop: Platform.OS === 'ios' ? space.md : insets.top + space.sm,
          paddingHorizontal: space.lg,
          justifyContent: 'space-between',
        }}>
        <IconButton name="close" label="Close" onPress={() => goBack()} />
        <Txt v="h2">Safety</Txt>
        <View style={{ width: 44 }} />
      </Row>
      <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: insets.bottom + space.huge }}>
        <Txt v="display">Have fun.{'\n'}Stay safe.</Txt>

        <Animated.View entering={FadeInDown.duration(450)} style={{ gap: space.md }}>
          <Txt v="h2">Trusted contact</Txt>
          <Txt v="caption" color="textMuted">
            For plan shares and SOS alerts. We never show their number to other Gather users.
          </Txt>
          {trusted ? (
            <View style={{ gap: space.sm, padding: space.lg, borderRadius: radius.xl, borderWidth: 2, borderColor: c.ink, backgroundColor: c.surface }}>
              <Txt v="h3">{trusted.name}</Txt>
              <Txt v="caption" color="textMuted">
                Phone on file · ready for share & SOS
              </Txt>
              <Button
                title="Remove"
                variant="secondary"
                onPress={() =>
                  confirm({
                    title: 'Remove trusted contact?',
                    body: 'You will need to add someone again before sharing plans or SOS.',
                    confirmLabel: 'Remove',
                    destructive: true,
                    onConfirm: async () => {
                      await clearTrustedContact();
                      toast('Trusted contact removed');
                    },
                  })
                }
              />
            </View>
          ) : (
            <View style={{ gap: space.sm }}>
              <TextInput
                placeholder="Their name"
                placeholderTextColor={c.textFaint}
                value={name}
                onChangeText={setName}
                style={{
                  height: 52,
                  borderRadius: radius.lg,
                  borderWidth: 2,
                  borderColor: c.hairline,
                  paddingHorizontal: space.lg,
                  color: c.text,
                  fontFamily: fonts.medium,
                  backgroundColor: c.surface,
                }}
              />
              <TextInput
                placeholder="10-digit mobile"
                placeholderTextColor={c.textFaint}
                value={phone}
                onChangeText={(t) => setPhone(t.replace(/\D/g, '').slice(0, 10))}
                keyboardType="phone-pad"
                style={{
                  height: 52,
                  borderRadius: radius.lg,
                  borderWidth: 2,
                  borderColor: c.hairline,
                  paddingHorizontal: space.lg,
                  color: c.text,
                  fontFamily: fonts.monoBold,
                  backgroundColor: c.surface,
                }}
              />
              <Button
                title="Save trusted contact"
                loading={saving}
                disabled={name.trim().length < 2 || phone.length !== 10}
                onPress={async () => {
                  setSaving(true);
                  try {
                    await setTrustedContact(name.trim(), phone);
                    toast('Trusted contact saved', 'success');
                    setName('');
                    setPhone('');
                  } catch (err) {
                    toast(err instanceof ApiError ? err.message : 'Could not save', 'danger');
                  } finally {
                    setSaving(false);
                  }
                }}
              />
            </View>
          )}
          <Button
            title="Send SOS now"
            variant="danger"
            onPress={() =>
              confirm({
                emoji: '🆘',
                title: 'Send SOS?',
                body: 'Alerts your trusted contact. For emergencies also call 112.',
                confirmLabel: 'Send SOS',
                destructive: true,
                onConfirm: async () => {
                  try {
                    await triggerSos();
                    toast('Trusted contact alerted', 'danger');
                  } catch (err) {
                    toast(err instanceof ApiError ? err.message : 'Add a trusted contact first', 'danger');
                  }
                },
              })
            }
          />
        </Animated.View>

        {TIPS.map((t, i) => (
          <Animated.View key={t.title} entering={FadeInDown.delay(80 + i * 70).duration(450)}>
            <Sticker fill={swatch[t.fill]} tilt={i % 2 ? 1.2 : -1.2} offset={4} r={radius.xl} borderColor={ON_SWATCH} shadowColor={c.ink}>
              <Row gap={space.md} style={{ padding: space.lg, alignItems: 'flex-start' }}>
                <Text style={{ fontSize: 30 }}>{t.emoji}</Text>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: fonts.display, fontSize: 17, color: ON_SWATCH }}>{t.title}</Text>
                  <Text style={{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: ON_SWATCH }}>{t.body}</Text>
                </View>
              </Row>
            </Sticker>
          </Animated.View>
        ))}
        <View style={{ marginTop: space.md, gap: space.sm }}>
          <Button title="Emergency? Call 112" variant="danger" onPress={() => Linking.openURL('tel:112')} />
          <Txt v="mono" color="textFaint" center>
            INDIA NATIONAL EMERGENCY NUMBER
          </Txt>
        </View>
      </ScrollView>
    </View>
  );
}
