import { ArchivoBlack_400Regular } from '@expo-google-fonts/archivo-black';
import { JetBrainsMono_500Medium, JetBrainsMono_700Bold } from '@expo-google-fonts/jetbrains-mono';
import {
  SpaceGrotesk_400Regular,
  SpaceGrotesk_500Medium,
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
  useFonts,
} from '@expo-google-fonts/space-grotesk';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { fetchAppConfig, isForceUpgrade } from '@/lib/app-config';
import { registerForPushAsync } from '@/lib/push';
import { useApp } from '@/store/app-store';
import { toast } from '@/store/ui';
import { palette, space, useIsDark } from '@/theme';
import { OverlayHost } from '@/ui/overlays';
import { Button, Screen, Txt } from '@/ui/primitives';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    ArchivoBlack_400Regular,
    SpaceGrotesk_400Regular,
    SpaceGrotesk_500Medium,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
    JetBrainsMono_500Medium,
    JetBrainsMono_700Bold,
  });
  const hydrated = useApp((s) => s.hydrated);
  const onboarded = useApp((s) => s.onboarded);
  const tokens = useApp((s) => s.tokens);
  const dark = useIsDark();
  const ready = fontsLoaded && hydrated;
  const [upgradeMessage, setUpgradeMessage] = useState<string | null>(null);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cfg = await fetchAppConfig();
      if (!cfg || cancelled) return;
      if (isForceUpgrade(cfg.minSupportedVersion)) {
        setUpgradeMessage(cfg.forceUpgradeMessage);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!onboarded || !tokens) return;
    void registerForPushAsync().then((token) => {
      if (token && typeof __DEV__ !== 'undefined' && __DEV__) {
        toast('Push notifications on', 'success');
      }
    });
  }, [onboarded, tokens]);

  if (!ready) return null;

  if (upgradeMessage) {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <Screen>
            <View style={{ flex: 1, justifyContent: 'center', padding: space.xxl, gap: space.lg }}>
              <Text style={{ fontSize: 48, textAlign: 'center' }}>⬆️</Text>
              <Txt v="h1" center>
                Update required
              </Txt>
              <Txt v="body" color="textMuted" center>
                {upgradeMessage}
              </Txt>
              <Button
                title="Open store"
                onPress={() => {
                  void Linking.openURL('https://play.google.com/store/apps/details?id=com.gather.app');
                }}
              />
            </View>
          </Screen>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    );
  }

  const p = dark ? palette.dark : palette.light;
  const base = dark ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: { ...base.colors, background: p.bg, card: p.surface, text: p.text, border: p.border, primary: p.primary },
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider value={navTheme}>
          <StatusBar style={dark ? 'light' : 'dark'} />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: p.bg }, animation: 'slide_from_right' }}>
            <Stack.Protected guard={!onboarded}>
              <Stack.Screen name="(auth)" options={{ animation: 'fade' }} />
            </Stack.Protected>
            <Stack.Protected guard={onboarded}>
              <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
              <Stack.Screen name="activity/[id]" />
              <Stack.Screen name="chat/[id]" />
              <Stack.Screen name="user/[id]" />
              <Stack.Screen name="notifications" />
              <Stack.Screen name="privacy" />
              <Stack.Screen name="verify" />
              <Stack.Screen name="edit-profile" />
              <Stack.Screen name="safety" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
              <Stack.Screen name="create" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
              <Stack.Screen name="report" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
            </Stack.Protected>
          </Stack>
          <OverlayHost />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
