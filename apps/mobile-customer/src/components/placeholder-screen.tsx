import { colors, nativeFontFamily, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

/** Temporary screen body until the real screen is built from the Figma design: the tab's title. */
export function PlaceholderScreen({ tab }: { tab: 'home' | 'providers' | 'bookings' | 'chat' }) {
  const { t } = useTranslation();
  return (
    <View style={styles.container}>
      <Text style={styles.title}>{t(`tabs.${tab}`)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing[4], backgroundColor: colors.neutral[50] },
  title: { fontFamily: nativeFontFamily.semibold, color: colors.neutral[700] },
});
