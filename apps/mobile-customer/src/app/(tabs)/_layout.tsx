import { usePageTransitions } from '@sernus/mobile-ui';
import { colors, nativeFontFamily } from '@sernus/ui-tokens';
import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';

/** Customer bottom tabs: Home, Providers, Bookings, Chat (no Profile tab); open to guests, who get Log in on Home's header. */
export default function CustomerTabsLayout() {
  const { t } = useTranslation();
  const { tabs } = usePageTransitions();
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.brand.primary,
        headerTitleStyle: { fontFamily: nativeFontFamily.semibold },
        ...tabs,
      }}
    >
      {/* Home, Providers and Bookings draw their own headers (logo or title, location button, tabs and more). */}
      <Tabs.Screen name="home" options={{ title: t('tabs.home'), headerShown: false }} />
      <Tabs.Screen name="providers" options={{ title: t('tabs.providers'), headerShown: false }} />
      <Tabs.Screen name="bookings" options={{ title: t('tabs.bookings'), headerShown: false }} />
      <Tabs.Screen name="chat" options={{ title: t('tabs.chat') }} />
    </Tabs>
  );
}
