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
import { usePush } from '@/hooks/use-push';
import { providerSearch } from '@/utils/provider-search-store';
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
  // The Providers tab's remembered category and filters.
  useEffect(() => void providerSearch.restore(), []);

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

/**
 * Browsing is open, so the tabs are always there; log in, sign up and the phone code only while logged
 * out (once logged in, the guard takes the customer back to where they were). The splash stays until we know.
 */
function RootStack() {
  const { status } = useAuth();
  const { stack } = usePageTransitions();
  // Push registration and opening a tapped push (15.7).
  usePush();

  useEffect(() => {
    if (status !== 'loading') SplashScreen.hideAsync();
  }, [status]);

  if (status === 'loading') return null;

  return (
    <Stack screenOptions={{ headerShown: false, ...stack }}>
      <Stack.Screen name="(tabs)" />
      {/* Opened by the emailed reset link, logged in or not. */}
      <Stack.Screen name="reset-password" />
      {/* Profile shows its logged-out state to guests, and Settings its language part. */}
      <Stack.Screen name="profile" />
      <Stack.Screen name="settings" />
      {/* Search and provider profiles are open to guests, like the tabs. */}
      <Stack.Screen name="search" />
      <Stack.Screen name="provider/[id]/index" />
      <Stack.Screen name="provider/[id]/gallery" />
      <Stack.Screen name="provider/[id]/reviews" />
      <Stack.Screen name="coming-soon" />
      <Stack.Protected guard={status === 'signedIn'}>
        <Stack.Screen name="account" />
        <Stack.Screen name="change-phone" />
        <Stack.Screen name="change-password" />
        <Stack.Screen name="addresses" />
        <Stack.Screen name="add-address" />
        <Stack.Screen name="edit-address/[id]" />
        <Stack.Screen name="saved-providers" />
        <Stack.Screen name="book/[id]" />
        <Stack.Screen name="booking/[id]" />
        <Stack.Screen name="pay/[id]" />
        <Stack.Screen name="review/[id]" />
        <Stack.Screen name="request-quote/[id]" />
        <Stack.Screen name="edit-request/[id]" />
        <Stack.Screen name="quote/[id]" />
        <Stack.Screen name="live-map/[id]" />
        <Stack.Screen name="chat/[id]" />
        <Stack.Screen name="notifications" />
        {/* Booking sent plays its own entrance (design.md → Booking sent motion), and there's no going back to the form. */}
        <Stack.Screen name="booking-sent/[id]" options={{ animation: 'fade', gestureEnabled: false }} />
      </Stack.Protected>
      {/* (auth) has no layout of its own, so each screen is named: a bare "(auth)" would guard nothing. */}
      <Stack.Protected guard={status === 'signedOut'}>
        <Stack.Screen name="(auth)/log-in" />
        <Stack.Screen name="(auth)/sign-up" />
        <Stack.Screen name="(auth)/verify-phone" />
        <Stack.Screen name="(auth)/forgot-password" />
      </Stack.Protected>
    </Stack>
  );
}
