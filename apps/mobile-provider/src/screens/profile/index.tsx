import { colors, nativeFontFamily, spacing, typeScale } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

export function ProfileScreen() {
  const { t } = useTranslation();
  return (
    <View style={styles.container}>
      <Text style={styles.title}>{t('tabs.profile')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing[4], backgroundColor: colors.neutral[50] },
  title: {
    fontFamily: nativeFontFamily.semibold,
    fontSize: typeScale.title.size,
    lineHeight: typeScale.title.lineHeight,
    color: colors.neutral[900],
  },
});
