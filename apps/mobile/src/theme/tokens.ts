/**
 * Gather design tokens — "Acid Sticker".
 * Sticker-style shapes (thick outlines, hard offset shadows, slight tilts) with an acid-neon palette.
 * Everything is a solid color: no gradients, no blurred shadows.
 */

/** Neon swatches used for categories, avatars and sticker cards. Text on top of them is always `ink.onSwatch`. */
export const swatch = {
  lime: '#C6FF3D',
  pink: '#FF4FD8',
  cyan: '#3DE8FF',
  orange: '#FF7A1A',
  yellow: '#FFE83D',
  violet: '#A47BFF',
  mint: '#3DFFA8',
  red: '#FF4D4D',
} as const;
export type SwatchName = keyof typeof swatch;

/** Text/icon color for anything drawn on a swatch (always near-black, in both modes). */
export const ON_SWATCH = '#0A0A0A';

export const palette = {
  dark: {
    bg: '#0A0A0A',
    surface: '#161616',
    surfaceAlt: '#232323',
    ink: '#F4F4EE', // outlines + hard shadows
    border: '#F4F4EE',
    hairline: '#2E2E2E',
    text: '#F4F4EE',
    textMuted: '#A3A39A',
    textFaint: '#66665F',
    primary: '#C6FF3D',
    onPrimary: '#0A0A0A',
    primaryText: '#C6FF3D', // primary used as text color
    accent: '#FF4FD8',
    success: '#3DFFA8',
    warning: '#FFE83D',
    danger: '#FF4D4D',
    overlay: 'rgba(0,0,0,0.72)',
  },
  light: {
    bg: '#F4F1E6',
    surface: '#FFFFFF',
    surfaceAlt: '#E9E5D6',
    ink: '#0A0A0A',
    border: '#0A0A0A',
    hairline: '#D8D3C2',
    text: '#0A0A0A',
    textMuted: '#55554E',
    textFaint: '#8E8E85',
    primary: '#C6FF3D',
    onPrimary: '#0A0A0A',
    primaryText: '#4A7A00', // lime is unreadable as text on cream, use a deep lime
    accent: '#D6249F',
    success: '#0F9D58',
    warning: '#B98900',
    danger: '#D92D2D',
    overlay: 'rgba(10,10,10,0.55)',
  },
} as const;

export type Palette = { [K in keyof typeof palette.dark]: string };

/** Bottom padding for scroll content so it clears the floating tab bar. */
export const TAB_BAR_SPACE = 124;

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, pill: 999 } as const;
export const stroke = { thin: 2, thick: 2.5 } as const;

export const fonts = {
  display: 'ArchivoBlack_400Regular',
  regular: 'SpaceGrotesk_400Regular',
  medium: 'SpaceGrotesk_500Medium',
  semibold: 'SpaceGrotesk_600SemiBold',
  bold: 'SpaceGrotesk_700Bold',
  mono: 'JetBrainsMono_500Medium',
  monoBold: 'JetBrainsMono_700Bold',
} as const;

export const type = {
  mega: { fontFamily: fonts.display, fontSize: 44, lineHeight: 46, letterSpacing: -1.5 },
  display: { fontFamily: fonts.display, fontSize: 32, lineHeight: 36, letterSpacing: -1 },
  h1: { fontFamily: fonts.display, fontSize: 25, lineHeight: 30, letterSpacing: -0.6 },
  h2: { fontFamily: fonts.display, fontSize: 19, lineHeight: 24, letterSpacing: -0.3 },
  h3: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 22, letterSpacing: -0.2 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  bodyMedium: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 22 },
  label: { fontFamily: fonts.bold, fontSize: 14, lineHeight: 18 },
  caption: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
  mono: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 16, letterSpacing: 0.2 },
  tag: { fontFamily: fonts.monoBold, fontSize: 10.5, lineHeight: 13, letterSpacing: 0.6 },
} as const;
export type TypeVariant = keyof typeof type;

/** A swatch that contrasts with `name` — used for banners behind an avatar of that color. */
export function contrastSwatch(name: SwatchName): SwatchName {
  const map: Record<SwatchName, SwatchName> = {
    lime: 'pink',
    pink: 'lime',
    cyan: 'orange',
    orange: 'cyan',
    yellow: 'violet',
    violet: 'yellow',
    mint: 'pink',
    red: 'cyan',
  };
  return map[name] ?? 'pink';
}
