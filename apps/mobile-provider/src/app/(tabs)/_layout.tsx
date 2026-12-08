import { colors, nativeFontFamily } from '@sernus/ui-tokens';
import { Tabs } from 'expo-router';

import { tabTitles } from '@/utils/tab-titles';

export default function ProviderTabsLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.brand.primary,
        headerTitleStyle: { fontFamily: nativeFontFamily.semibold },
      }}
    >
      <Tabs.Screen name="jobs" options={{ title: tabTitles.jobs }} />
      <Tabs.Screen name="profile" options={{ title: tabTitles.profile }} />
    </Tabs>
  );
}
