import type { PublicPhoto } from '@sernus/contracts';
import { Text, TopBar } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { usePickedAddress, useProviderProfile } from '@/hooks/use-providers';

/** Photos the grid shows at first and adds with each Load more. */
const PAGE = 12;
const COLUMNS = 3;

/** C02 Provider Gallery / All: every photo in a 3-column grid, 12 at a time; a photo opens the viewer. */
export function ProviderGalleryScreen({ id }: { id: string }) {
  const { t } = useTranslation('customer');
  const copy = 'providerProfile.galleryPage';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const picked = usePickedAddress();
  const profile = useProviderProfile(id, picked.address?.id ?? null, { enabled: picked.ready });
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<number | null>(null);

  const p = profile.data;
  const photos = p?.photos.gallery ?? [];
  const count = photos.length;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar title={p ? t(`${copy}.title`, { provider: p.name }) : ''} backLabel={t('providerProfile.back')} onBack={() => router.back()} />
      {!p ? (
        <ActivityIndicator color={colors.brand.primary} style={styles.loading} />
      ) : (
        <FlatList
          data={photos.slice(0, shown)}
          keyExtractor={(photo) => photo.id}
          numColumns={COLUMNS}
          columnWrapperStyle={styles.gridRow}
          contentContainerStyle={[styles.grid, { paddingBottom: insets.bottom + spacing[6] }]}
          ListHeaderComponent={
            <Text tone="muted" style={styles.intro}>
              {t(`${copy}.intro`, { count, provider: p.name })}
            </Text>
          }
          renderItem={({ item, index }) => (
            <Pressable accessibilityRole="imagebutton" accessibilityLabel={t(`${copy}.photo`, { index: index + 1, count })} onPress={() => setOpen(index)} style={styles.thumb}>
              <Image source={item.thumbnailUrl ?? item.url} style={StyleSheet.absoluteFill} contentFit="cover" />
            </Pressable>
          )}
          ListFooterComponent={
            shown < count ? (
              <View style={styles.more}>
                <Text variant="label" tone="muted">
                  {t(`${copy}.showing`, { shown, count })}
                </Text>
                <Pressable accessibilityRole="button" onPress={() => setShown(shown + PAGE)} hitSlop={8}>
                  <Text variant="label" weight="semibold" tone="brand">
                    {t(`${copy}.loadMore`)}
                  </Text>
                </Pressable>
              </View>
            ) : undefined
          }
        />
      )}
      {open !== null ? <PhotoViewer photos={photos} start={open} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}

/** C02 Provider Gallery / Photo viewer: one photo full size on the scrim, swipe for the next, "3 of 24". */
function PhotoViewer({ photos, start, onClose }: { photos: PublicPhoto[]; start: number; onClose: () => void }) {
  const { t } = useTranslation('customer');
  const copy = 'providerProfile.galleryPage';
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(start);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View testID="photo-viewer" style={[styles.viewer, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.viewerBar}>
          <Pressable accessibilityRole="button" accessibilityLabel={t(`${copy}.close`)} onPress={onClose} hitSlop={8}>
            <LineIcon name="close" color={colors.neutral.white} />
          </Pressable>
          <Text variant="label" weight="semibold" tone="inverse">
            {t(`${copy}.position`, { index: index + 1, count: photos.length })}
          </Text>
          <View style={styles.spacer} />
        </View>
        <FlatList
          data={photos}
          keyExtractor={(photo) => photo.id}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={start}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item }) => <Image source={item.url} style={{ width, height: '100%', backgroundColor: colors.neutral.scrimSurface }} contentFit="contain" />}
        />
        {photos.length > 1 ? (
          <Text variant="caption" tone="inverse" style={styles.swipe}>
            {t(`${copy}.swipe`)}
          </Text>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  loading: { marginTop: spacing[10] },
  grid: { padding: spacing[4], gap: spacing[2] },
  gridRow: { gap: spacing[2] },
  intro: { marginBottom: spacing[3] },
  thumb: { flex: 1 / COLUMNS, aspectRatio: 1, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.brand.primaryLight },
  more: { flexDirection: 'row', justifyContent: 'center', gap: spacing[2], marginTop: spacing[4] },
  viewer: { flex: 1, backgroundColor: colors.neutral.scrim },
  viewerBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing[4] },
  spacer: { width: 20 },
  swipe: { textAlign: 'center', padding: spacing[4] },
});
