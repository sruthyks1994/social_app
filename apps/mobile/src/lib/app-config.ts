import Constants from 'expo-constants';

import { API_PREFIX } from './config';

export type AppConfig = {
  minSupportedVersion: string;
  latestVersion: string;
  forceUpgradeMessage: string;
  mapProvider: string;
  features: Record<string, boolean>;
};

function parseVersion(v: string): number[] {
  return v.split('.').map((p) => Number.parseInt(p.replace(/\D/g, ''), 10) || 0);
}

/** true when current app is older than the server minimum. */
export function isForceUpgrade(minSupported: string, current = appVersion()): boolean {
  const a = parseVersion(current);
  const b = parseVersion(minSupported);
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x < y) return true;
    if (x > y) return false;
  }
  return false;
}

export function appVersion() {
  return Constants.expoConfig?.version ?? '1.0.0';
}

export async function fetchAppConfig(): Promise<AppConfig | null> {
  try {
    const res = await fetch(`${API_PREFIX}/app-config`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as AppConfig;
  } catch {
    return null;
  }
}
