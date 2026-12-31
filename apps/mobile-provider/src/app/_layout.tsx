import { Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold, useFonts } from '@expo-google-fonts/figtree';
import * as Sentry from '@sentry/react-native';
import { useAuth } from '@sernus/mobile-core';
import { usePageTransitions } from '@sernus/mobile-ui';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { AppProviders } from '@/components/app-providers';
import { connectQueryClientToPhone, outbox, queryClient } from '@/utils/query-client';
import { startSentry } from '@/utils/sentry';

import '@/utils/i18n';

startSentry();
SplashScreen.preventAutoHideAsync();

// Wrapped so Sentry also catches errors React throws while rendering, and touch breadcrumbs.
export default Sentry.wrap(RootLayout);

function RootLayout() {
  const [fontsLoaded] = useFonts({ Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold });

  useEffect(() => connectQueryClientToPhone(), []);

  if (!fontsLoaded) return null;

  // Writes saved while offline come back from the encrypted outbox and are sent once there is signal.
  return (
    <PersistQueryClientProvider client={queryClient} persistOptions={outbox.persistOptions} onSuccess={() => queryClient.resumePausedMutations()}>
      <AppProviders queryClient={queryClient}>
        <StatusBar style="dark" />
        <RootStack />
      </AppProviders>
    </PersistQueryClientProvider>
  );
}

/** Signed-in screens only while signed in, sign-in only while signed out; the splash stays until we know. */
function RootStack() {
  const { status } = useAuth();
  const { stack } = usePageTransitions();

  useEffect(() => {
    if (status !== 'loading') SplashScreen.hideAsync();
  }, [status]);

  if (status === 'loading') return null;
  const signedIn = status === 'signedIn';

  return (
    <Stack screenOptions={{ headerShown: false, ...stack }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" />
      </Stack.Protected>
      {/* (auth) has no layout of its own, so each screen is named: a bare "(auth)" would guard nothing. */}
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="(auth)/sign-in" />
      </Stack.Protected>
    </Stack>
  );
}
