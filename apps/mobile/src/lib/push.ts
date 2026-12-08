import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { api } from './api';

/** Register for Expo push when a native build / permissions allow it. No-op on web / Expo Go gaps. */
export async function registerForPushAsync(): Promise<string | null> {
  try {
    // Dynamic import so web/typecheck still works if the native module is absent.
    const Notifications = await import('expo-notifications');
    if (Platform.OS === 'web') return null;

    const { status: existing } = await Notifications.getPermissionsAsync();
    let finalStatus = existing;
    if (existing !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') return null;

    const projectId =
      Constants.easConfig?.projectId ??
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas
        ?.projectId;
    const token = (
      await Notifications.getExpoPushTokenAsync(
        projectId ? { projectId } : undefined,
      )
    ).data;

    await api('/notifications/device-token', {
      method: 'POST',
      json: {
        token,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
      },
    });
    return token;
  } catch {
    return null;
  }
}
