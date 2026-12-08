import { colors, nativeFontFamily } from '@sernus/ui-tokens';
import { Tabs } from 'expo-router';

import { tabTitles } from '@/utils/tab-titles';

/** Customer bottom tabs: Home, Providers, Bookings, Chat (no Profile tab). */
export default function CustomerTabsLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.brand.primary,
        headerTitleStyle: { fontFamily: nativeFontFamily.semibold },
      }}
    >
      <Tabs.Screen name="home" options={{ title: tabTitles.home }} />
      <Tabs.Screen name="providers" options={{ title: tabTitles.providers }} />
      <Tabs.Screen name="bookings" options={{ title: tabTitles.bookings }} />
      <Tabs.Screen name="chat" options={{ title: tabTitles.chat }} />
    </Tabs>
  );
}
