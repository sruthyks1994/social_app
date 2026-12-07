import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { View } from 'react-native';

import { useOnboarding } from '@/store/onboarding';
import { radius, space, useTheme } from '@/theme';
import { AuthStep } from '@/ui/auth-step';
import { Avatar, Input } from '@/ui/components';
import { Row, Txt } from '@/ui/primitives';

const THIS_YEAR = new Date().getFullYear();

export default function ProfileSetup() {
  const { c } = useTheme();
  const { name, birthYear, bio, set } = useOnboarding();
  const year = Number(birthYear);
  const age = birthYear.length === 4 ? THIS_YEAR - year : null;
  const tooYoung = age !== null && age < 18;
  const invalidYear = birthYear.length === 4 && (year < 1930 || year > THIS_YEAR);
  const valid = name.trim().length >= 2 && age !== null && !tooYoung && !invalidYear;

  return (
    <AuthStep
      step={3}
      title="Tell us about you"
      subtitle="This is how people will see you on Gather."
      cta="Continue"
      disabled={!valid}
      onNext={() => router.push('/interests')}>
      <View style={{ gap: space.lg }}>
        <View style={{ alignItems: 'center', marginBottom: space.sm }}>
          <Avatar name={name || '?'} gradient="lime" size={96} />
          <Txt v="caption" color="textMuted" style={{ marginTop: space.sm }}>
            You can add photos after signing up
          </Txt>
        </View>
        <Input
          label="First name"
          icon="person-outline"
          placeholder="Your first name"
          value={name}
          onChangeText={(t) => set({ name: t })}
          autoCapitalize="words"
          maxLength={30}
        />
        <Input
          label="Year of birth"
          icon="calendar-outline"
          placeholder="e.g. 1998"
          value={birthYear}
          onChangeText={(t) => set({ birthYear: t.replace(/\D/g, '').slice(0, 4) })}
          keyboardType="number-pad"
          maxLength={4}
        />
        {tooYoung || invalidYear ? (
          <Txt v="caption" color="danger" style={{ marginTop: -space.sm, marginLeft: 4 }}>
            {tooYoung ? 'You need to be 18 or older to use Gather.' : 'Please enter a valid year.'}
          </Txt>
        ) : null}
        <Input
          label="Short bio (optional)"
          placeholder="Weekend trekker, chai enthusiast…"
          value={bio}
          onChangeText={(t) => set({ bio: t })}
          multiline
          maxLength={160}
        />
        <Row
          gap={space.sm}
          style={{
            borderWidth: 2,
            borderStyle: 'dashed',
            borderColor: c.hairline,
            padding: space.md,
            borderRadius: radius.lg,
            alignItems: 'flex-start',
          }}>
          <Ionicons name="lock-closed" size={16} color={c.primaryText} style={{ marginTop: 2 }} />
          <Txt v="caption" color="primaryText" style={{ flex: 1 }}>
            Only your age is shown — and you can hide it any time in Privacy settings.
          </Txt>
        </Row>
      </View>
    </AuthStep>
  );
}
