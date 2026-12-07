import { Ionicons } from '@expo/vector-icons';

import { ON_SWATCH } from '@/theme';
import type { VerificationBadges as Badges } from '@/types/models';

import { Pill, Row } from './primitives';

/** Public verification badges — the only verification data ever shown to other users. */
export function VerificationBadges({ badges }: { badges: Badges }) {
  return (
    <Row gap={6} style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
      {badges.phone ? <Pill tone="mint" label="Phone" tilt={-3} icon={<Ionicons name="call" size={10} color={ON_SWATCH} />} /> : null}
      {badges.photo ? (
        <Pill tone="cyan" label="Photo verified" tilt={2} icon={<Ionicons name="camera" size={10} color={ON_SWATCH} />} />
      ) : null}
      {badges.id ? (
        <Pill tone="violet" label="ID verified" tilt={-2} icon={<Ionicons name="shield-checkmark" size={10} color={ON_SWATCH} />} />
      ) : null}
    </Row>
  );
}
