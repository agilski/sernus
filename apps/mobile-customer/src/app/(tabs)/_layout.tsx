import { Text, usePageTransitions } from '@sernus/mobile-ui';
import { colors, nativeFontFamily } from '@sernus/ui-tokens';
import { Tabs } from 'expo-router';
import { StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';

import { tabBarIconFor } from '@/components/tab-icon';
import { useChatTabDot } from '@/hooks/use-chats';
import { useBookingsTabDot } from '@/hooks/use-notifications';

/** Customer bottom tabs: Home, Providers, Bookings, Chat (no Profile tab); open to guests, who get Log in in the headers. */
export default function CustomerTabsLayout() {
  const { t } = useTranslation();
  const { t: tc } = useTranslation('customer');
  const { tabs } = usePageTransitions();
  const chatDot = useChatTabDot();
  const bookingsDot = useBookingsTabDot();
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.brand.primary,
        headerTitleStyle: { fontFamily: nativeFontFamily.semibold },
        // Drawn with the app's Text so it follows the phone's text size only up to the app's cap.
        tabBarLabel: ({ focused, color, children }) => (
          <Text variant="micro" weight={focused ? 'bold' : 'medium'} numberOfLines={1} style={{ color }}>
            {children}
          </Text>
        ),
        ...tabs,
      }}
    >
      {/* Every tab draws its own header (logo or title, location button, tabs and more). */}
      <Tabs.Screen name="home" options={{ title: t('tabs.home'), headerShown: false, tabBarIcon: tabBarIconFor('home') }} />
      <Tabs.Screen name="providers" options={{ title: t('tabs.providers'), headerShown: false, tabBarIcon: tabBarIconFor('providers') }} />
      {/* The dot shows while something about a booking arrived since the tab was last open (15.7). */}
      <Tabs.Screen
        name="bookings"
        options={{
          title: t('tabs.bookings'),
          headerShown: false,
          tabBarIcon: tabBarIconFor('bookings'),
          tabBarBadge: bookingsDot ? '' : undefined,
          tabBarBadgeStyle: styles.dot,
          tabBarAccessibilityLabel: bookingsDot ? tc('notifications.bookingsTabDot') : undefined,
        }}
      />
      {/* The dot shows while a thread has unread messages (15.6); a plain dot, no count. */}
      <Tabs.Screen
        name="chat"
        options={{
          title: t('tabs.chat'),
          headerShown: false,
          tabBarIcon: tabBarIconFor('chat'),
          tabBarBadge: chatDot ? '' : undefined,
          tabBarBadgeStyle: styles.dot,
          tabBarAccessibilityLabel: chatDot ? tc('chat.tabDot') : undefined,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  // An 8 px red dot, as the Payment due tab draws it.
  dot: { minWidth: 8, maxHeight: 8, borderRadius: 4, backgroundColor: colors.red.solid },
});
