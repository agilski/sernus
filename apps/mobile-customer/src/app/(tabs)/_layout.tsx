import { useAuth } from '@sernus/mobile-core';
import { usePageTransitions } from '@sernus/mobile-ui';
import { colors, nativeFontFamily } from '@sernus/ui-tokens';
import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { LogInPill } from '@/components/log-in-pill';
import { ProfileButton } from '@/components/profile-button';

/** Customer bottom tabs: Home, Providers, Bookings, Chat (no Profile tab); open to guests, who get Log in on Home. */
export default function CustomerTabsLayout() {
  const { t } = useTranslation();
  const { tabs } = usePageTransitions();
  const { status } = useAuth();
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.brand.primary,
        headerTitleStyle: { fontFamily: nativeFontFamily.semibold },
        ...tabs,
      }}
    >
      <Tabs.Screen name="home" options={{ title: t('tabs.home'), headerRight: () => (status === 'signedOut' ? <LogInPill /> : <ProfileButton />) }} />
      {/* Providers draws its own header: title, location button, search bar. */}
      <Tabs.Screen name="providers" options={{ title: t('tabs.providers'), headerShown: false }} />
      <Tabs.Screen name="bookings" options={{ title: t('tabs.bookings') }} />
      <Tabs.Screen name="chat" options={{ title: t('tabs.chat') }} />
    </Tabs>
  );
}
