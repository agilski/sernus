import { CHAT_TEXT_MAX, type ChatMessage } from '@sernus/contracts';
import { formatDate, formatTime, type Locale } from '@sernus/i18n';
import { Button, MAX_FONT_SCALE, Text, useTextScale } from '@sernus/mobile-ui';
import { colors, nativeFontFamily, radius, spacing, typeScale } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { Image, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BottomSheet } from '@/components/bottom-sheet';
import { LineIcon } from '@/components/line-icon';
import { dateOn } from '@/utils/booking-dates';
import { dayKind } from '@/utils/chat';

export interface MessageBarProps {
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  onAttach: () => void;
}

/** C07 message bar: attach a photo, Type a message, and Send (grey until there is text). */
export function MessageBar({ value, onChange, onSend, onAttach }: MessageBarProps) {
  const { t } = useTranslation('customer');
  const insets = useSafeAreaInsets();
  const textScale = useTextScale();
  const ready = value.trim().length > 0;
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, spacing[3]) }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('chat.thread.attach')} onPress={onAttach} style={styles.attach}>
        <LineIcon name="image" size={20} />
      </Pressable>
      <TextInput
        allowFontScaling={textScale.allowFontScaling}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        value={value}
        onChangeText={onChange}
        placeholder={t('chat.thread.placeholder')}
        placeholderTextColor={colors.grey.placeholder}
        maxLength={CHAT_TEXT_MAX}
        multiline
        style={[styles.field, { fontSize: typeScale.body.size * textScale.scale }]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('chat.thread.send')}
        accessibilityState={{ disabled: !ready }}
        disabled={!ready}
        onPress={onSend}
        style={[styles.send, { backgroundColor: ready ? colors.brand.primary : colors.grey.disabled }]}
      >
        <LineIcon name="send" size={20} color={colors.neutral.white} strokeWidth={2.2} />
      </Pressable>
    </View>
  );
}

/** C07 Attach photo: Take photo, Choose from gallery, Cancel. */
export function PhotoSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (source: 'camera' | 'gallery') => void }) {
  const { t } = useTranslation('customer');
  return (
    <BottomSheet isPresented={open} onDismiss={onClose} containerColor={colors.neutral.white}>
      <View style={styles.sheet}>
        <Text variant="title" weight="bold" accessibilityRole="header">
          {t('chat.thread.photoSheet.title')}
        </Text>
        <Pressable accessibilityRole="button" onPress={() => onPick('camera')} style={styles.option}>
          <LineIcon name="camera" />
          <Text variant="button" weight="semibold">
            {t('chat.thread.photoSheet.takePhoto')}
          </Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => onPick('gallery')} style={styles.option}>
          <LineIcon name="image" />
          <Text variant="button" weight="semibold">
            {t('chat.thread.photoSheet.chooseGallery')}
          </Text>
        </Pressable>
        <View style={styles.cancel}>
          <Button variant="secondary" label={t('chat.thread.photoSheet.cancel')} onPress={onClose} />
        </View>
      </View>
    </BottomSheet>
  );
}

export interface PhotoViewerProps {
  message: ChatMessage | null;
  mine: boolean;
  now: Date;
  locale: Locale;
  zone: string;
  onClose: () => void;
}

/** C07 Photo viewer: the photo on a dark screen, who sent it and when ("Today, 08:26"). */
export function PhotoViewer({ message, mine, now, locale, zone, onClose }: PhotoViewerProps) {
  const { t } = useTranslation('customer');
  const insets = useSafeAreaInsets();
  if (!message) return null;
  const kind = dayKind(message.sentAt, now, zone);
  const day = kind === 'today' ? t('chat.today') : kind === 'yesterday' ? t('chat.yesterday') : formatDate(dateOn(message.sentAt, zone), locale);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View testID="photo-viewer" style={[styles.viewer, { paddingTop: insets.top }]}>
        <View style={styles.viewerTop}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('chat.thread.viewer.close')} onPress={onClose} hitSlop={spacing[2]}>
            <LineIcon name="close" size={24} color={colors.neutral.white} />
          </Pressable>
          <View>
            <Text weight="bold" tone="inverse">
              {mine ? t('chat.thread.viewer.you') : (message.sender?.name ?? '')}
            </Text>
            <Text variant="caption" style={styles.viewerWhen}>
              {t('chat.thread.viewer.when', { day, time: formatTime(message.sentAt, locale, zone) })}
            </Text>
          </View>
        </View>
        <View style={styles.viewerPhoto}>{message.photo?.url && <Image source={{ uri: message.photo.url }} style={styles.full} resizeMode="contain" accessibilityIgnoresInvertColors />}</View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing[2], paddingHorizontal: spacing[3], paddingTop: spacing[3], backgroundColor: colors.neutral.white, borderTopWidth: 1, borderTopColor: colors.neutral.line },
  attach: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.neutral.bg, borderWidth: 1, borderColor: colors.neutral.line, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  field: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.neutral.line,
    backgroundColor: colors.neutral.bg,
    paddingHorizontal: spacing[4],
    paddingTop: 12,
    paddingBottom: 12,
    fontFamily: nativeFontFamily.regular,
    fontSize: typeScale.body.size,
    color: colors.neutral.ink,
  },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  sheet: { paddingHorizontal: spacing[4], paddingTop: spacing[4], paddingBottom: spacing[6], gap: spacing[2] },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], minHeight: 48, paddingHorizontal: spacing[4], borderRadius: radius.control, borderWidth: 1, borderColor: colors.neutral.line },
  cancel: { marginTop: spacing[2] },
  viewer: { flex: 1, backgroundColor: colors.neutral.scrim },
  viewerTop: { flexDirection: 'row', alignItems: 'center', gap: spacing[4], paddingHorizontal: spacing[4], height: 60 },
  viewerWhen: { color: colors.grey.placeholder },
  viewerPhoto: { flex: 1, justifyContent: 'center', backgroundColor: colors.neutral.scrim },
  full: { width: '100%', height: '100%' },
});
