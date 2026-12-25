import { usePageTransitions } from '@sernus/mobile-ui';
import { colors, nativeFontFamily } from '@sernus/ui-tokens';
import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';

/** Customer bottom tabs: Home, Providers, Bookings, Chat (no Profile tab). */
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
      <Tabs.Screen name="home" options={{ title: t('tabs.home') }} />
      <Tabs.Screen name="providers" options={{ title: t('tabs.providers') }} />
      <Tabs.Screen name="bookings" options={{ title: t('tabs.bookings') }} />
      <Tabs.Screen name="chat" options={{ title: t('tabs.chat') }} />
    </Tabs>
  );
}
