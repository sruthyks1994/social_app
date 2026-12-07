import type { SwatchName } from '@/theme/tokens';
import type { Geo } from '@/types/models';

export type MapPin =
  | { kind: 'me'; id: 'me'; geo: Geo; name: string; swatch: SwatchName; uri?: string; vibeEmoji?: string }
  | {
      kind: 'person';
      id: string;
      geo: Geo;
      name: string;
      swatch: SwatchName;
      uri?: string;
      vibeEmoji?: string;
      vibeText?: string;
      verified: boolean;
    }
  | { kind: 'plan'; id: string; geo: Geo; emoji: string; swatch: SwatchName; title: string; soon: boolean };

export type GatherMapProps = {
  pins: MapPin[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Initial centre. */
  center: Geo;
  /** Change `key` to pan the map to `geo`. */
  focus?: { geo: Geo; key: number };
  dark: boolean;
  /** Bottom inset (px) so pins aren't hidden under overlays when focusing. */
  bottomInset?: number;
};
