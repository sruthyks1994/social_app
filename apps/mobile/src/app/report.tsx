import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';

import { goBack } from '@/lib/nav';
import { useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useApp } from '@/store/app-store';
import { ON_SWATCH, radius, space, swatch, useTheme } from '@/theme';
import { IconButton, Input } from '@/ui/components';
import { Button, PressableScale, Row, tap, Txt } from '@/ui/primitives';

const REASONS = [
  { key: 'fake', label: 'Fake profile or scam' },
  { key: 'harassment', label: 'Harassment or hate' },
  { key: 'unsafe', label: 'Felt unsafe at a meetup' },
  { key: 'inappropriate', label: 'Inappropriate content' },
  { key: 'spam', label: 'Spam or selling' },
  { key: 'other', label: 'Something else' },
];

export default function Report() {
  const { subject } = useLocalSearchParams<{ subject?: string }>();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const report = useApp((s) => s.report);
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', padding: space.xxxl, gap: space.md }}>
        <Animated.View
          entering={ZoomIn.springify()}
          style={{
            width: 88,
            height: 88,
            borderRadius: 44,
            backgroundColor: swatch.lime,
            borderWidth: 2.5,
            borderColor: c.ink,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <Ionicons name="checkmark" size={44} color={ON_SWATCH} />
        </Animated.View>
        <Animated.View entering={FadeIn.delay(200)} style={{ alignItems: 'center', gap: space.sm }}>
          <Txt v="h1" center>
            Thanks for telling us
          </Txt>
          <Txt v="body" color="textMuted" center>
            We acknowledge within 24 hours and aim to resolve within 15 days (IT Rules). They won&apos;t know who reported them.
          </Txt>
        </Animated.View>
        <Button title="Done" onPress={() => goBack()} style={{ alignSelf: 'stretch', marginTop: space.lg }} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Row
        style={{
          paddingTop: Platform.OS === 'ios' ? space.md : insets.top + space.sm,
          paddingHorizontal: space.lg,
          justifyContent: 'space-between',
        }}>
        <IconButton name="close" onPress={() => goBack()} />
        <Txt v="h3">Report</Txt>
        <View style={{ width: 44 }} />
      </Row>
      <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 140 }} keyboardShouldPersistTaps="handled">
        <Txt v="h1">What&apos;s wrong{subject ? ` with ${subject}` : ''}?</Txt>
        <Txt v="body" color="textMuted">
          Reports are confidential. If you&apos;re in immediate danger, call 112.
        </Txt>
        <View style={{ gap: space.sm }}>
          {REASONS.map((r) => {
            const on = reason === r.key;
            return (
              <PressableScale key={r.key} onPress={() => setReason(r.key)} scaleTo={0.98}>
                <Row
                  style={{
                    padding: space.lg,
                    borderRadius: radius.lg,
                    borderWidth: 2,
                    borderColor: on ? c.ink : c.hairline,
                    backgroundColor: on ? swatch.pink : c.surface,
                    justifyContent: 'space-between',
                  }}>
                  <Txt v="bodyMedium" color={on ? ON_SWATCH : 'text'}>
                    {r.label}
                  </Txt>
                  <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? ON_SWATCH : c.textFaint} />
                </Row>
              </PressableScale>
            );
          })}
        </View>
        {reason ? <Input placeholder="Add details (optional)" value={details} onChangeText={setDetails} multiline maxLength={500} /> : null}
      </ScrollView>
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          padding: space.xl,
          paddingBottom: Math.max(insets.bottom, space.lg),
          backgroundColor: c.bg,
        }}>
        <Button
          title="Submit report"
          disabled={!reason}
          onPress={async () => {
            try {
              await report(subject ?? '', reason!);
              tap('success');
              setSent(true);
            } catch {
              tap('warning');
            }
          }}
        />
      </View>
    </View>
  );
}
