import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import Animated, { FadeInDown, useAnimatedStyle, withSpring, ZoomIn } from 'react-native-reanimated';

import { useApp } from '@/store/app-store';
import { toast } from '@/store/ui';
import { fonts, ON_SWATCH, radius, space, swatch, type SwatchName, useTheme } from '@/theme';
import { Header, type IconName } from '@/ui/components';
import { Card, Chip, Row, Screen, Sticker, tap, Txt } from '@/ui/primitives';

type Step = { key: 'phone' | 'photo' | 'id'; icon: IconName; fill: SwatchName; title: string; body: string; time: string };

const STEPS: Step[] = [
  {
    key: 'phone',
    icon: 'call',
    fill: 'mint',
    title: 'Phone number',
    body: 'Confirmed with a one-time code when you signed up.',
    time: 'DONE AT SIGN-UP',
  },
  {
    key: 'photo',
    icon: 'camera',
    fill: 'cyan',
    title: 'Photo check',
    body: "A quick video selfie proves you match your photos. It's deleted right after.",
    time: '~30 SECONDS',
  },
  {
    key: 'id',
    icon: 'id-card',
    fill: 'violet',
    title: 'Government ID',
    body: 'Checked via DigiLocker by a licensed partner. We keep the result — never the document or its number.',
    time: '~2 MINUTES',
  },
];

export default function Verify() {
  const { c } = useTheme();
  const badges = useApp((s) => s.me.badges);
  const verify = useApp((s) => s.verify);
  const [busy, setBusy] = useState<string | null>(null);
  const done = Object.values(badges).filter(Boolean).length;
  const bar = useAnimatedStyle(() => ({ width: withSpring(`${(done / 3) * 100}%`, { damping: 16 }) }), [done]);

  const run = async (k: 'photo' | 'id') => {
    setBusy(k);
    await verify(k);
    setBusy(null);
    tap('success');
    toast(k === 'photo' ? 'Photo verified — badge unlocked 📸' : 'ID verified — full trust mode 🛡️', 'success');
  };

  return (
    <Screen>
      <Header title="Verification" />
      <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.xl, paddingBottom: space.huge }}>
        <Animated.View entering={FadeInDown.duration(450)}>
          <Sticker fill={swatch.lime} tilt={-1.5} offset={6} r={radius.xxl} borderColor={ON_SWATCH} shadowColor={c.ink}>
            <View style={{ padding: space.xl, gap: space.md }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 40 }}>{done === 3 ? '🏆' : '🛡️'}</Text>
                <Text style={{ fontFamily: fonts.display, fontSize: 40, color: ON_SWATCH }}>{done}/3</Text>
              </Row>
              <Text style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 26, color: ON_SWATCH }}>
                {done === 3 ? 'Fully verified. Certified real human.' : 'Prove you are a real human'}
              </Text>
              <View
                style={{
                  height: 14,
                  borderRadius: 7,
                  borderWidth: 2,
                  borderColor: ON_SWATCH,
                  backgroundColor: '#F4F4EE',
                  overflow: 'hidden',
                }}>
                <Animated.View style={[{ height: '100%', backgroundColor: ON_SWATCH }, bar]} />
              </View>
              <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: ON_SWATCH }}>
                Others only see your badges — never your documents, number or selfie.
              </Text>
            </View>
          </Sticker>
        </Animated.View>

        {STEPS.map((s, i) => {
          const complete = badges[s.key];
          return (
            <Animated.View key={s.key} entering={FadeInDown.delay(100 + i * 80).duration(450)}>
              <Card>
                <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
                  <View
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 14,
                      backgroundColor: swatch[s.fill],
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderWidth: 2,
                      borderColor: ON_SWATCH,
                    }}>
                    <Ionicons name={s.icon} size={22} color={ON_SWATCH} />
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Txt v="h3">{s.title}</Txt>
                    <Txt v="caption" color="textMuted">
                      {s.body}
                    </Txt>
                    <Txt v="mono" color="textFaint">
                      {s.time}
                    </Txt>
                  </View>
                  {complete ? (
                    <Animated.View
                      entering={ZoomIn.springify().damping(9)}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 17,
                        backgroundColor: swatch.lime,
                        borderWidth: 2,
                        borderColor: c.ink,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}>
                      <Ionicons name="checkmark" size={20} color={ON_SWATCH} accessibilityLabel="Done" />
                    </Animated.View>
                  ) : busy === s.key ? (
                    <ActivityIndicator color={c.primaryText} />
                  ) : s.key !== 'phone' ? (
                    <Chip label="Start" size="sm" selected onPress={() => run(s.key as 'photo' | 'id')} />
                  ) : null}
                </Row>
              </Card>
            </Animated.View>
          );
        })}
        <Txt v="mono" color="textFaint" center>
          DEV: PHOTO/ID VERIFY INSTANTLY · PROD USES DIGILOCKER PARTNER
        </Txt>
      </ScrollView>
    </Screen>
  );
}
