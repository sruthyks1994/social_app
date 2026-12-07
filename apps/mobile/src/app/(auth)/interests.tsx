import { useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { INTERESTS } from '@/data/seed';
import { ApiError } from '@/lib/api';
import { useApp } from '@/store/app-store';
import { useOnboarding } from '@/store/onboarding';
import { toast } from '@/store/ui';
import { space } from '@/theme';
import { AuthStep } from '@/ui/auth-step';
import { Chip, tap, Txt } from '@/ui/primitives';

const MIN = 3;

export default function Interests() {
  const draft = useOnboarding();
  const complete = useApp((s) => s.completeOnboarding);
  const [picked, setPicked] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  const toggle = (i: string) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : p.length >= 10 ? p : [...p, i]));
  const remaining = MIN - picked.length;

  return (
    <AuthStep
      step={4}
      title="What are you into?"
      subtitle="Pick at least 3. We'll use these to suggest activities and people."
      cta={remaining > 0 ? `Pick ${remaining} more` : `Let's go · ${picked.length} selected`}
      disabled={remaining > 0}
      loading={loading}
      onNext={async () => {
        setLoading(true);
        try {
          await complete({
            name: draft.name.trim(),
            birthYear: Number(draft.birthYear),
            bio: draft.bio.trim(),
            interests: picked,
          });
          tap('success');
        } catch (err) {
          toast(err instanceof ApiError ? err.message : 'Could not finish setup', 'danger');
        } finally {
          setLoading(false);
        }
      }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {INTERESTS.map((i, idx) => (
          <Animated.View key={i} entering={FadeIn.delay(idx * 25)}>
            <Chip label={i} selected={picked.includes(i)} onPress={() => toggle(i)} />
          </Animated.View>
        ))}
      </View>
      <Txt v="caption" color="textFaint" style={{ marginTop: space.lg }}>
        You can change these later from your profile.
      </Txt>
    </AuthStep>
  );
}
