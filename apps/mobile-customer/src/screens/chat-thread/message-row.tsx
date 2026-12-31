import type { ChatMessage, DoerTitle, WorkWord } from '@sernus/contracts';
import { formatDate, formatTime, type Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { cardTitle, dayKind, firstName, statusLine } from '@/utils/chat';

import { bookingLine } from './thread-header';
import type { Pending } from './use-outbox';

/** What the rows need to word things: the provider's category words and the clock. */
export interface RowContext {
  locale: Locale;
  zone: string;
  now: Date;
  doer: DoerTitle;
  work: WorkWord;
  providerName: string;
  onViewBooking: (bookingId: string) => void;
  onOpenPhoto: (message: ChatMessage) => void;
}

/** "Today", "Yesterday" or "Wed 12 Nov", in a grey pill. */
export function DayRow({ at, date, context }: { at: string; date: string; context: RowContext }) {
  const { t } = useTranslation('customer');
  const kind = dayKind(at, context.now, context.zone);
  return (
    <View style={styles.dayRow}>
      <View style={styles.dayPill}>
        <Text variant="caption" weight="semibold" tone="muted">
          {kind === 'today' ? t('chat.today') : kind === 'yesterday' ? t('chat.yesterday') : formatDate(date, context.locale)}
        </Text>
      </View>
    </View>
  );
}

export function MessageRow({ message, mine, labelled, context }: { message: ChatMessage; mine: boolean; labelled: boolean; context: RowContext }) {
  const { t } = useTranslation('customer');
  const time = formatTime(message.sentAt, context.locale, context.zone);

  if (message.kind === 'status' && message.status) {
    const { key, name } = statusLine(message.status);
    const text = t(`chat.thread.line.${key}`, {
      name: name ?? '',
      doer: t(`chat.thread.doer.${context.doer}`),
      work: t(`chat.thread.work.${context.work}`),
      provider: context.providerName,
    });
    return (
      <View style={styles.centred}>
        <View style={styles.statusPill}>
          <Text variant="caption" weight="semibold" tone="brand" style={styles.centerText}>
            {text}
          </Text>
        </View>
        <Text variant="micro" tone="muted">
          {time}
        </Text>
      </View>
    );
  }

  if (message.kind === 'booking_card' && message.booking) {
    const booking = message.booking;
    return (
      <View style={styles.centred}>
        <View style={styles.card}>
          <View style={styles.cardIcon}>
            <LineIcon name="calendar" size={18} color={colors.brand.primary} strokeWidth={1.8} />
          </View>
          <View style={styles.cardText}>
            <Text variant="label" weight="bold">
              {t(`chat.thread.card.${cardTitle(booking.status)}`)}
            </Text>
            <Text variant="label" tone="muted">
              {bookingLine(booking, context.locale, context.zone, t)}
            </Text>
            <Pressable accessibilityRole="button" onPress={() => context.onViewBooking(booking.id)} hitSlop={spacing[2]}>
              <Text variant="label" weight="bold" tone="brand">
                {t('chat.thread.viewBooking')}
              </Text>
            </Pressable>
          </View>
        </View>
        <Text variant="micro" tone="muted">
          {time}
        </Text>
      </View>
    );
  }

  const sender = message.sender;
  const role = sender?.role === 'operator' ? t(`bookingDetail.doerTitle.${context.doer}`) : sender ? t(`chat.thread.role.${sender.role}`) : '';
  return (
    <View style={[styles.messageRow, mine ? styles.mineRow : styles.theirRow]}>
      {labelled && sender && (
        <Text variant="caption" weight="semibold" tone="muted" style={styles.label}>
          {t('chat.thread.label', { name: firstName(sender.name ?? ''), role })}
        </Text>
      )}
      {message.kind === 'photo' ? (
        <PhotoBubble uri={message.photo?.thumbnailUrl ?? message.photo?.url ?? null} onOpen={message.photo?.url ? () => context.onOpenPhoto(message) : undefined} />
      ) : (
        <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
          <Text tone={mine ? 'inverse' : 'default'}>{message.body}</Text>
        </View>
      )}
      <Text variant="micro" tone="muted" style={mine ? styles.endText : undefined}>
        {time}
      </Text>
    </View>
  );
}

/** A photo; before it is ready (cleaning) a placeholder. */
function PhotoBubble({ uri, onOpen, veil }: { uri: string | null; onOpen?: () => void; veil?: React.ReactNode }) {
  const { t } = useTranslation('customer');
  const body = (
    <View style={styles.photo}>
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />
      ) : (
        <View accessible accessibilityLabel={t('chat.thread.photoPreparing')}>
          <LineIcon name="image" size={32} color={colors.brand.primary} strokeWidth={1.8} />
        </View>
      )}
      {veil}
    </View>
  );
  return onOpen ? (
    <Pressable accessibilityRole="button" accessibilityLabel={t('chat.thread.openPhoto')} onPress={onOpen}>
      {body}
    </Pressable>
  ) : (
    body
  );
}

/** A message on its way: Sending..., or Not sent. Tap to retry. */
export function PendingRow({ item, onRetry }: { item: Pending; onRetry: () => void }) {
  const { t } = useTranslation('customer');
  const failed = item.status === 'failed';
  const content =
    item.kind === 'photo' ? (
      <PhotoBubble
        uri={item.photo.uri}
        veil={
          <View style={styles.veilWrap}>
            <View style={styles.veil} />
            {failed ? (
              <View style={styles.failedMark}>
                <Text weight="bold" tone="inverse">
                  !
                </Text>
              </View>
            ) : (
              <ActivityIndicator color={colors.neutral.white} />
            )}
          </View>
        }
      />
    ) : (
      <View style={[styles.bubble, styles.mine, !failed && styles.sending]}>
        <Text tone="inverse">{item.body}</Text>
      </View>
    );
  return (
    <View style={[styles.messageRow, styles.mineRow]}>
      {failed ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('chat.thread.notSent')} onPress={onRetry} style={styles.mineRow}>
          {content}
          <Text variant="micro" weight="semibold" style={styles.failed}>
            {t('chat.thread.notSent')}
          </Text>
        </Pressable>
      ) : (
        <>
          {content}
          <Text variant="micro" weight="medium" tone="muted" accessibilityLiveRegion="polite">
            {t('chat.thread.sending')}
          </Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  dayRow: { alignItems: 'center', marginVertical: spacing[2] },
  dayPill: { backgroundColor: colors.grey.banner, borderRadius: radius.control, paddingHorizontal: spacing[3], paddingVertical: spacing[1] },
  centred: { alignItems: 'center', gap: spacing[1], marginVertical: spacing[2], paddingHorizontal: spacing[3] },
  statusPill: { backgroundColor: colors.brand.primaryLight, borderRadius: radius.control, paddingHorizontal: spacing[3], paddingVertical: spacing[2], maxWidth: '85%' },
  centerText: { textAlign: 'center' },
  card: { flexDirection: 'row', gap: spacing[3], alignSelf: 'stretch', marginHorizontal: spacing[3], padding: spacing[4], backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line },
  cardIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center' },
  cardText: { flex: 1, gap: 2 },
  messageRow: { marginVertical: spacing[2], gap: spacing[1], maxWidth: '72%' },
  mineRow: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  theirRow: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  label: { marginLeft: spacing[1] },
  bubble: { borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 10 },
  mine: { backgroundColor: colors.brand.primary },
  theirs: { backgroundColor: colors.neutral.white, borderWidth: 1, borderColor: colors.neutral.line },
  sending: { opacity: 0.7 },
  endText: { textAlign: 'right' },
  // Figma: a 220×165 photo with rounded corners, a dark veil while sending.
  photo: { width: 220, height: 165, borderRadius: radius.control, overflow: 'hidden', backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center' },
  veilWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  veil: { ...StyleSheet.absoluteFill, backgroundColor: colors.neutral.ink, opacity: 0.4 },
  failedMark: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.red.solid, alignItems: 'center', justifyContent: 'center' },
  failed: { color: colors.red.solid, marginTop: spacing[1] },
});
