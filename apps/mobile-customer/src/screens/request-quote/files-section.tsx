import { QUOTE_BRIEF_FILES_MAX } from '@sernus/contracts';
import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { File } from 'expo-file-system';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { proofSize } from '@/utils/payment-proof';

/** A reference file on the form: one already on the request, or one picked now and its upload. */
export type BriefFile =
  | { key: string; kind: 'saved'; mediaId: string; index: number }
  | { key: string; kind: 'picked'; name: string; size: number; uri: string; status: 'uploading' | 'done' | 'failed'; mediaId: string | null };

/** Deletes the picker's copy of a file (in the app's cache): no copy stays once it isn't needed. */
export const discardCopy = (uri: string) => {
  try {
    new File(uri).delete();
  } catch {
    // Already gone.
  }
};

export interface FilesSectionProps {
  files: BriefFile[];
  error: string | null;
  onAdd: () => void;
  onRemove: (key: string) => void;
  onRetry: (key: string) => void;
}

/** Reference files: up to 5 photos or PDFs, 10 MB each, each uploaded as soon as it is picked. */
export function FilesSection({ files, error, onAdd, onRemove, onRetry }: FilesSectionProps) {
  const { t } = useTranslation('customer');
  const copy = 'quote.request';
  return (
    <View style={styles.card}>
      <View style={styles.heading}>
        <Text variant="bodyLg" weight="bold">
          {t(`${copy}.files`)}
        </Text>
        <Text variant="caption" tone="muted">
          {t(`${copy}.optional`)}
        </Text>
      </View>
      {files.map((f) => {
        const name = f.kind === 'saved' ? t(`${copy}.savedFile`, { n: f.index }) : f.name;
        const status =
          f.kind === 'saved'
            ? null
            : t(f.status === 'uploading' ? `${copy}.fileUploading` : f.status === 'failed' ? `${copy}.fileFailed` : `${copy}.fileUploaded`, { size: proofSize(f.size) });
        return (
          <View key={f.key} style={styles.file}>
            <LineIcon name="file" size={20} color={colors.brand.primary} />
            <View style={styles.fileText}>
              <Text variant="label" weight="semibold" numberOfLines={1}>
                {name}
              </Text>
              {status && (
                <Text variant="caption" tone={f.kind === 'picked' && f.status === 'failed' ? 'danger' : 'muted'}>
                  {status}
                </Text>
              )}
            </View>
            {f.kind === 'picked' && f.status === 'failed' && (
              <Pressable accessibilityRole="button" onPress={() => onRetry(f.key)} hitSlop={spacing[2]}>
                <Text variant="label" weight="bold" tone="brand">
                  {t(`${copy}.fileRetry`)}
                </Text>
              </Pressable>
            )}
            <Pressable accessibilityRole="button" accessibilityLabel={t(`${copy}.fileRemove`, { name })} onPress={() => onRemove(f.key)} hitSlop={spacing[2]}>
              <LineIcon name="close" size={18} color={colors.neutral.muted} />
            </Pressable>
          </View>
        );
      })}
      {files.length < QUOTE_BRIEF_FILES_MAX && (
        <Pressable accessibilityRole="button" accessibilityLabel={t(`${copy}.addFiles`)} onPress={onAdd} style={styles.add}>
          <LineIcon name="upload" size={22} color={colors.brand.primary} />
          <Text variant="button" weight="bold" tone="brand">
            {t(`${copy}.addFiles`)}
          </Text>
          <Text variant="caption" tone="muted">
            {t(`${copy}.filesHint`)}
          </Text>
        </Pressable>
      )}
      {error && (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[3] },
  heading: { flexDirection: 'row', alignItems: 'baseline', gap: spacing[2] },
  file: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], borderWidth: 1, borderColor: colors.neutral.line, borderRadius: radius.control, padding: spacing[3] },
  fileText: { flex: 1, gap: 2 },
  add: { alignItems: 'center', gap: spacing[1], borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.brand.primary, borderRadius: radius.control, paddingVertical: spacing[4] },
});
