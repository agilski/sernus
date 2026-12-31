import { Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';

import { BottomSheet } from '@/components/bottom-sheet';
import { LineIcon } from '@/components/line-icon';
import { useUploadBookingPhoto } from '@/hooks/use-booking';

import { SectionTitle } from './section-title';

/** The frame's limit (the API takes up to 10 MB). */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png']);

export type PhotoState = { status: 'none' } | { status: 'uploading' } | { status: 'ready'; mediaId: string } | { status: 'failed' };

export interface PhotoSectionProps {
  onChange: (photo: PhotoState) => void;
}

type Problem = 'tooBig' | 'wrongType' | 'cameraDenied' | 'failed';

/** 5. Photo (optional): Take a photo or choose from gallery; uploaded at once so Submit can use it. */
export function PhotoSection({ onChange }: PhotoSectionProps) {
  const { t } = useTranslation('customer');
  const upload = useUploadBookingPhoto();
  const [choosing, setChoosing] = useState(false);
  const [uri, setUri] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  const pick = async (source: 'camera' | 'gallery') => {
    setChoosing(false);
    setProblem(null);
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) return setProblem('cameraDenied');
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 };
    const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.canceled ? undefined : result.assets[0];
    if (!asset) return;
    const mimeType = asset.mimeType ?? 'image/jpeg';
    const fileSize = asset.fileSize ?? (await (await fetch(asset.uri)).blob()).size;
    if (!PHOTO_TYPES.has(mimeType)) return setProblem('wrongType');
    if (fileSize > PHOTO_MAX_BYTES) return setProblem('tooBig');

    setUri(asset.uri);
    onChange({ status: 'uploading' });
    upload.mutate(
      { uri: asset.uri, mimeType, fileSize },
      {
        onSuccess: (mediaId) => onChange({ status: 'ready', mediaId }),
        onError: () => {
          setProblem('failed');
          onChange({ status: 'failed' });
        },
      },
    );
  };

  const remove = () => {
    upload.reset();
    setUri(null);
    setProblem(null);
    onChange({ status: 'none' });
  };

  return (
    <View style={styles.section}>
      <SectionTitle title={t('booking.photo.heading')} />
      {uri ? (
        <View style={styles.picked}>
          <Image source={{ uri }} style={styles.thumb} accessibilityIgnoresInvertColors />
          <View style={styles.pickedText}>
            {upload.isPending ? (
              <View style={styles.busy}>
                <ActivityIndicator size="small" color={colors.brand.primary} />
                <Text variant="label" tone="muted">
                  {t('booking.photo.uploading')}
                </Text>
              </View>
            ) : upload.isSuccess ? (
              <Text variant="label" weight="semibold">
                {t('booking.photo.added')}
              </Text>
            ) : null}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('booking.photo.removeLabel')} onPress={remove} hitSlop={spacing[2]}>
            <Text variant="body" weight="bold" tone="brand">
              {t('booking.photo.remove')}
            </Text>
          </Pressable>
        </View>
      ) : (
        <>
          <Pressable accessibilityRole="button" onPress={() => setChoosing(true)} style={styles.add}>
            <Text variant="button" weight="semibold">
              {t('booking.photo.add')}
            </Text>
          </Pressable>
          <Text variant="caption" tone="muted" style={styles.center}>
            {t('booking.photo.hint')}
          </Text>
          <Text variant="caption" tone="muted" style={styles.center}>
            {t('booking.photo.limit')}
          </Text>
        </>
      )}
      {problem && (
        <Text variant="caption" weight="semibold" accessibilityLiveRegion="polite" style={styles.problem}>
          {t(`booking.photo.${problem}`)}
        </Text>
      )}
      <BottomSheet isPresented={choosing} onDismiss={() => setChoosing(false)} containerColor={colors.neutral.white}>
        <View style={styles.sheet}>
          <Text variant="h3" weight="bold" accessibilityRole="header">
            {t('booking.photo.chooseTitle')}
          </Text>
          <Pressable accessibilityRole="button" onPress={() => void pick('camera')} style={styles.option}>
            <LineIcon name="camera" color={colors.brand.primary} />
            <Text variant="button" weight="semibold">
              {t('booking.photo.takePhoto')}
            </Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void pick('gallery')} style={styles.option}>
            <LineIcon name="image" color={colors.brand.primary} />
            <Text variant="button" weight="semibold">
              {t('booking.photo.chooseGallery')}
            </Text>
          </Pressable>
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { padding: spacing[4], gap: spacing[2] },
  add: { height: 48, borderRadius: 10, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white, alignItems: 'center', justifyContent: 'center', marginTop: spacing[2] },
  center: { textAlign: 'center' },
  picked: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], marginTop: spacing[2] },
  thumb: { width: 56, height: 56, borderRadius: 10, backgroundColor: colors.neutral.bg },
  pickedText: { flex: 1 },
  busy: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  problem: { color: colors.tone.problem.text },
  sheet: { paddingHorizontal: spacing[5], paddingTop: spacing[4], paddingBottom: spacing[6], gap: spacing[1] },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], minHeight: 56, borderBottomWidth: 1, borderBottomColor: colors.neutral.line },
});
