import { Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { Image } from 'expo-image';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';

/** A photo the viewer can show: a link that opens now. */
export interface ViewerPhoto {
  id: string;
  url: string;
}

/**
 * C02 Provider Gallery / Photo viewer: one photo full size on the scrim, swipe for the next, "3 of 24".
 * Also the booking's work evidence (C03 5).
 */
export function PhotoViewer({ photos, start, onClose }: { photos: readonly ViewerPhoto[]; start: number; onClose: () => void }) {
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
  viewer: { flex: 1, backgroundColor: colors.neutral.scrim },
  viewerBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing[4] },
  spacer: { width: 20 },
  swipe: { textAlign: 'center', padding: spacing[4] },
});
