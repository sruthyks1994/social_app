import { router } from 'expo-router';
import { useState } from 'react';
import { TextInput, View } from 'react-native';

import { ApiError } from '@/lib/api';
import { useApp } from '@/store/app-store';
import { toast } from '@/store/ui';
import { fonts, ON_SWATCH, radius, space, swatch, useTheme } from '@/theme';
import { AuthStep } from '@/ui/auth-step';
import { Row, Txt } from '@/ui/primitives';

export default function Phone() {
  const { c } = useTheme();
  const requestOtp = useApp((s) => s.requestOtp);
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const valid = /^[6-9]\d{9}$/.test(phone);

  const formatted = phone.replace(/(\d{5})(\d{0,5})/, (_, a, b) => (b ? `${a} ${b}` : a));

  return (
    <AuthStep
      step={1}
      title="What's your number?"
      subtitle="We'll text or WhatsApp a code. Your number is never shown on your profile."
      cta="Send code"
      disabled={!valid}
      loading={loading}
      onNext={async () => {
        setLoading(true);
        try {
          const res = await requestOtp(phone);
          if (res.devCode) toast(`Dev code: ${res.devCode}`, 'success');
          router.push('/otp');
        } catch (err) {
          toast(err instanceof ApiError ? err.message : 'Could not send code', 'danger');
        } finally {
          setLoading(false);
        }
      }}>
      <Row gap={space.sm}>
        <View
          style={{
            height: 62,
            paddingHorizontal: space.lg,
            borderRadius: radius.lg,
            backgroundColor: c.surface,
            borderWidth: 2.5,
            borderColor: c.ink,
            justifyContent: 'center',
          }}>
          <Txt v="h3">🇮🇳 +91</Txt>
        </View>
        <TextInput
          autoFocus
          value={formatted}
          onChangeText={(t) => setPhone(t.replace(/\D/g, '').slice(0, 10))}
          keyboardType="phone-pad"
          placeholder="98765 43210"
          placeholderTextColor={c.textFaint}
          maxLength={11}
          style={[
            {
              flex: 1,
              minWidth: 0,
              height: 62,
              borderRadius: radius.lg,
              borderWidth: 2.5,
              borderColor: valid ? c.ink : c.hairline,
              backgroundColor: valid ? swatch.lime : c.surface,
              paddingHorizontal: space.lg,
              color: valid ? ON_SWATCH : c.text,
              fontFamily: fonts.monoBold,
              fontSize: 20,
              letterSpacing: 1,
            },
            { outlineStyle: 'none' } as object,
          ]}
        />
      </Row>
      <Txt v="caption" color="textFaint" style={{ marginTop: space.md }}>
        By continuing you agree to our Terms and Privacy Policy. Message rates may apply.
      </Txt>
    </AuthStep>
  );
}
