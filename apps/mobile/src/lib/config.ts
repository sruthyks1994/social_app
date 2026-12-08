import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Nest API base URL (no trailing slash). Override with EXPO_PUBLIC_API_URL.
 * Android emulator → 10.0.2.2; iOS sim / web → localhost.
 */
function defaultHost() {
  if (Platform.OS === 'android') return 'http://10.0.2.2:3000';
  return 'http://localhost:3000';
}

const extra = Constants.expoConfig?.extra as { apiUrl?: string } | undefined;

export const API_URL = (
  process.env.EXPO_PUBLIC_API_URL ||
  // Local Expo web/dev should hit the machine API, not production extra.apiUrl.
  (typeof __DEV__ !== 'undefined' && __DEV__ ? defaultHost() : undefined) ||
  extra?.apiUrl ||
  defaultHost()
).replace(/\/$/, '');

export const API_PREFIX = `${API_URL}/v1`;
