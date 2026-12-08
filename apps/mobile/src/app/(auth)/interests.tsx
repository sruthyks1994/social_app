import { useState } from 'react';
import { View } from 'react-native';

import { ApiError } from '@/lib/api';
import { useApp } from '@/store/app-store';
import { useOnboarding } from '@/store/onboarding';
import { toast } from '@/store/ui';
import type { PlaceFavorite } from '@/types/models';
import { AuthStep } from '@/ui/auth-step';
import { InterestPicker } from '@/ui/interest-picker';
import { tap, Txt } from '@/ui/primitives';
import { space } from '@/theme';

const MIN = 3;

export default function Interests() {
  const draft = useOnboarding();
  const complete = useApp((s) => s.completeOnboarding);
  const [interestIds, setInterestIds] = useState<string[]>([]);
  const [labels, setLabels] = useState<string[]>([]);
  const [placeIds, setPlaceIds] = useState<string[]>([]);
  const [places, setPlaces] = useState<PlaceFavorite[]>([]);
  const [loading, setLoading] = useState(false);

  const remaining = MIN - labels.length;

  return (
    <AuthStep
      step={4}
      title="What are you into?"
      subtitle="Pick parents, subs, and favorite places. We'll match you with people nearby."
      cta={remaining > 0 ? `Pick ${remaining} more` : `Let's go · ${labels.length} selected`}
      disabled={remaining > 0}
      loading={loading}
      onNext={async () => {
        setLoading(true);
        try {
          await complete({
            name: draft.name.trim(),
            birthYear: Number(draft.birthYear),
            bio: draft.bio.trim(),
            interests: labels,
            interestIds,
            placeIds,
          });
          tap('success');
        } catch (err) {
          toast(err instanceof ApiError ? err.message : 'Could not finish setup', 'danger');
        } finally {
          setLoading(false);
        }
      }}>
      <InterestPicker
        selectedIds={interestIds}
        selectedLabels={labels}
        placeIds={placeIds}
        places={places}
        onChange={(next) => {
          setInterestIds(next.interestIds);
          setLabels(next.labels);
          setPlaceIds(next.placeIds);
          setPlaces(next.places);
        }}
      />
      <View style={{ marginTop: space.lg }}>
        <Txt v="caption" color="textFaint">
          Existing community tags appear as you type. Spelling suggestions are optional.
        </Txt>
      </View>
    </AuthStep>
  );
}
