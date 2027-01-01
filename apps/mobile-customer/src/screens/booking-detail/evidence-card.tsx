import type { DoerTitle, JobEvidence } from '@sernus/contracts';
import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { Image } from 'expo-image';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { PhotoViewer, type ViewerPhoto } from '@/components/photo-viewer';

/** Thumbnails on the card; "View all N photos" opens the rest in the viewer. */
const THUMBS = 3;

/** C03 5 Work evidence: three thumbnails (104 × 64), a photo opens full size. Left out with no photos (Massage takes none). */
export function EvidenceCard({ evidence }: { evidence: JobEvidence }) {
  const { t } = useTranslation('customer');
  const [open, setOpen] = useState<number | null>(null);
  const photos: (ViewerPhoto & { thumb: string })[] = evidence.photos.flatMap((p) => (p.status === 'ready' && p.url ? [{ id: p.id, url: p.url, thumb: p.thumbnailUrl ?? p.url }] : []));
  if (photos.length === 0) return null;
  return (
    <View style={styles.card}>
      <Text variant="bodyLg" weight="bold">
        {t('bookingDetail.evidence.title')}
      </Text>
      <View style={styles.thumbs}>
        {photos.slice(0, THUMBS).map((p, i) => (
          <Pressable
            key={p.id}
            testID="evidence-photo"
            accessibilityRole="imagebutton"
            accessibilityLabel={t('bookingDetail.evidence.photo', { index: i + 1, count: photos.length })}
            onPress={() => setOpen(i)}
            style={styles.thumb}
          >
            <Image source={p.thumb} style={StyleSheet.absoluteFill} contentFit="cover" />
          </Pressable>
        ))}
        {/* Keep each thumbnail a third wide when there are fewer than three. */}
        {Array.from({ length: Math.max(0, THUMBS - photos.length) }, (_, i) => (
          <View key={`gap-${i}`} style={styles.gap} />
        ))}
      </View>
      {photos.length > THUMBS ? (
        <Pressable accessibilityRole="button" onPress={() => setOpen(0)} hitSlop={spacing[2]}>
          <Text variant="label" weight="semibold" tone="brand">
            {t('bookingDetail.evidence.viewAll', { count: photos.length })}
          </Text>
        </Pressable>
      ) : null}
      {open !== null ? <PhotoViewer photos={photos} start={open} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}

/** C03 5 the doer's note: grey block with a 4 px accent and who wrote it (the job's operator). */
export function NoteCard({ note, doer, author }: { note: string; doer: DoerTitle; author: string | null }) {
  const { t } = useTranslation('customer');
  return (
    <View style={styles.card}>
      <Text variant="bodyLg" weight="bold">
        {t(`bookingDetail.evidence.noteTitle.${doer}`)}
      </Text>
      <View style={styles.note}>
        <Text>{note}</Text>
        {author ? (
          <Text variant="caption" tone="muted">
            {author}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[3] },
  thumbs: { flexDirection: 'row', gap: spacing[2] },
  thumb: { flex: 1, height: 64, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.brand.primaryLight },
  gap: { flex: 1 },
  note: { backgroundColor: colors.neutral.bg, borderRadius: radius.md, borderLeftWidth: 4, borderLeftColor: colors.bookingStatus.on_progress.fg, padding: spacing[3], gap: spacing[2] },
});
