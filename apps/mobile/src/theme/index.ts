import { useColorScheme } from 'react-native';

import { useApp } from '@/store/app-store';

import { palette, type Palette } from './tokens';

export * from './tokens';

/** Gather is dark-first: "system" only goes light when the device explicitly asks for it. */
export function useIsDark() {
  const system = useColorScheme();
  const pref = useApp((s) => s.themePref);
  return pref === 'system' ? system !== 'light' : pref === 'dark';
}

export function useTheme(): { c: Palette; dark: boolean } {
  const dark = useIsDark();
  return { c: dark ? palette.dark : palette.light, dark };
}
