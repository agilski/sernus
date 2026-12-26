import type { PublicPhoto } from '@sernus/contracts';
import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

/** C02 Gallery: the first three photos and "See all N photos" (left out without photos). */
export function GalleryCard({ photos, onSeeAll }: { photos: PublicPhoto[]; onSeeAll: () => void }) {
  const { t } = useTranslation('customer');
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text variant="bodyLg" weight="bold" accessibilityRole="header">
          {t('providerProfile.gallery')}
        </Text>
        <Pressable accessibilityRole="button" onPress={onSeeAll} hitSlop={8}>
          <Text variant="label" weight="semibold" tone="brand">
            {t('providerProfile.seeAllPhotos', { count: photos.length })}
          </Text>
        </Pressable>
      </View>
      <View style={styles.row}>
        {photos.slice(0, 3).map((p) => (
          <Pressable key={p.id} onPress={onSeeAll} style={styles.thumb} accessible={false}>
            <Image source={p.thumbnailUrl ?? p.url} style={StyleSheet.absoluteFill} contentFit="cover" />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[3] },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  row: { flexDirection: 'row', gap: spacing[2] },
  thumb: { flex: 1, aspectRatio: 1, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.brand.primaryLight },
});
