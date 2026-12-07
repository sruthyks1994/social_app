import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { ApiError } from '@/lib/api';
import { useApp } from '@/store/app-store';
import { toast } from '@/store/ui';
import { fonts, ON_SWATCH, radius, space, swatch, useTheme } from '@/theme';
import { AuthStep } from '@/ui/auth-step';
import { PressableScale, Row, tap, Txt } from '@/ui/primitives';

const LEN = 6;

export default function Otp() {
  const { c } = useTheme();
  const phone = useApp((s) => s.pendingPhone);
  const requestOtp = useApp((s) => s.requestOtp);
  const verifyOtp = useApp((s) => s.verifyOtp);
  const lastDevCode = useApp((s) => s.lastDevCode);
  const [code, setCode] = useState('');
  const [seconds, setSeconds] = useState(30);
  const [loading, setLoading] = useState(false);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));

  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, []);

  const verify = async (value: string) => {
    if (value.length !== LEN) {
      shake.set(
        withSequence(
          withTiming(-8, { duration: 50 }),
          withTiming(8, { duration: 50 }),
          withTiming(-6, { duration: 50 }),
          withTiming(0, { duration: 50 }),
        ),
      );
      tap('warning');
      return;
    }
    setLoading(true);
    try {
      const res = await verifyOtp(phone, value);
      tap('success');
      if (res.onboarded) {
        // Root layout switches to tabs via onboarded guard.
      } else {
        router.push('/profile-setup');
      }
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Wrong code', 'danger');
      tap('warning');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthStep
      step={2}
      title="Enter the code"
      subtitle={`Sent to +91 ${phone.slice(0, 5)} ${phone.slice(5)}.${lastDevCode ? ` Dev code: ${lastDevCode}` : ''}`}
      cta="Verify"
      disabled={code.length !== LEN}
      loading={loading}
      onNext={() => verify(code)}>
      <View>
        <Animated.View style={[{ flexDirection: 'row', gap: space.sm, justifyContent: 'space-between' }, shakeStyle]}>
          {Array.from({ length: LEN }).map((_, i) => {
            const active = i === code.length;
            const filled = i < code.length;
            return (
              <View
                key={i}
                style={{
                  flex: 1,
                  maxWidth: 56,
                  aspectRatio: 0.82,
                  borderRadius: radius.lg,
                  backgroundColor: filled ? swatch.lime : c.surface,
                  transform: [{ rotate: filled ? `${i % 2 ? 3 : -3}deg` : '0deg' }],
                  borderWidth: 2.5,
                  borderColor: active || filled ? c.ink : c.hairline,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                <Txt style={{ fontFamily: fonts.display, fontSize: 26, color: filled ? ON_SWATCH : c.text }}>{code[i] ?? ''}</Txt>
              </View>
            );
          })}
        </Animated.View>
        <TextInput
          ref={input}
          autoFocus
          value={code}
          onChangeText={(t) => {
            const v = t.replace(/\D/g, '').slice(0, LEN);
            setCode(v);
            if (v.length === LEN) void verify(v);
          }}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          maxLength={LEN}
          caretHidden
          style={[
            { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.011, color: 'transparent' },
            { outlineStyle: 'none' } as object,
          ]}
        />
      </View>
      <Row style={{ marginTop: space.xl, justifyContent: 'center' }} gap={4}>
        <Txt v="body" color="textMuted">
          Didn&apos;t get it?
        </Txt>
        {seconds > 0 ? (
          <Txt v="label" color="textFaint">
            Resend in 0:{seconds.toString().padStart(2, '0')}
          </Txt>
        ) : (
          <PressableScale
            onPress={async () => {
              setSeconds(30);
              try {
                const res = await requestOtp(phone);
                if (res.devCode) toast(`Dev code: ${res.devCode}`, 'success');
              } catch (err) {
                toast(err instanceof ApiError ? err.message : 'Could not resend', 'danger');
              }
            }}>
            <Txt v="label" color="primaryText">
              Resend code
            </Txt>
          </PressableScale>
        )}
      </Row>
    </AuthStep>
  );
}
