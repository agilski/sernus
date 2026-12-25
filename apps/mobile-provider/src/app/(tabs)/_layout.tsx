import { usePageTransitions } from '@sernus/mobile-ui';
import { colors, nativeFontFamily } from '@sernus/ui-tokens';
import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';

export default function ProviderTabsLayout() {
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
      <Tabs.Screen name="jobs" options={{ title: t('tabs.jobs') }} />
      <Tabs.Screen name="profile" options={{ title: t('tabs.profile') }} />
    </Tabs>
  );
}
