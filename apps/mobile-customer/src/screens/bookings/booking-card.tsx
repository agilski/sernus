import type { CustomerBookingCard } from '@sernus/contracts';
import { formatTimeRange, type Locale } from '@sernus/i18n';
import { Button, ButtonBar, SkeletonBlock, SkeletonText, StatusBadge, Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { dateTile } from '@/utils/booking-dates';
import { cardLine, pastActions, type CardLine } from '@/utils/booking-list';

export interface BookingCardProps {
  card: CustomerBookingCard;
  now: number;
  locale: Locale;
  zone: string;
  onOpen: () => void;
  onReview: () => void;
  onAgain: () => void;
}

/**
 * A My Bookings card (C04, option B, a ticket): date tile, service (+ N more), provider, time,
 * price, status pill, then the coloured status line under the tear line. Past cards add Leave a
 * review or the stars, and Book again or Request again. No reference and no type tag.
 */
export function BookingCard({ card, now, locale, zone, onOpen, onReview, onAgain }: BookingCardProps) {
  const { t } = useTranslation('customer');
  const tile = dateTile(card.startsAt, locale, zone);
  const more = card.services.length - 1;
  const provider = card.provider.name ?? '';
  const priced = !(card.type === 'quote' && card.total === 0);
  const line = cardLine(card, now);
  const actions = pastActions(card, now);

  const buttons: { key: string; role: 'main' | 'other'; node: ReactElement }[] = [];
  if (actions.review === 'leave') buttons.push({ key: 'review', role: 'main', node: <Button size="md" label={t('bookings.leaveReview')} onPress={onReview} /> });
  if (actions.again) {
    const label = actions.again === 'book' ? t('bookings.bookAgain') : t('bookings.requestAgain');
    buttons.push({ key: 'again', role: actions.review === 'leave' ? 'other' : 'main', node: <Button size="md" variant="secondary" label={label} onPress={onAgain} /> });
  }

  return (
    <View testID={`booking-${card.id}`} style={styles.card}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('bookings.open', { service: card.service.title, provider })} onPress={onOpen}>
        <View style={styles.top}>
          <View style={styles.tile}>
            <View style={styles.band}>
              <Text variant="micro" weight="bold" style={styles.month}>
                {tile.month}
              </Text>
            </View>
            <Text variant="h3" weight="bold">
              {tile.day}
            </Text>
            <Text variant="micro" weight="medium" tone="muted">
              {tile.weekday}
            </Text>
          </View>
          <View style={styles.body}>
            <View style={styles.titleRow}>
              <Text variant="bodyLg" weight="bold" numberOfLines={1} style={styles.title}>
                {card.service.title}
                {more > 0 && (
                  <Text variant="label" weight="medium" tone="muted">
                    {t('bookings.moreServices', { count: more })}
                  </Text>
                )}
              </Text>
              <StatusBadge status={card.status} />
            </View>
            <Text variant="label" tone="muted" numberOfLines={1}>
              {provider}
            </Text>
            <View style={styles.whenRow}>
              <LineIcon name="clock" size={16} color={colors.brand.primary} />
              <Text variant="label" weight="semibold" style={styles.when}>
                {card.allDay ? t('bookings.allDay') : formatTimeRange(card.startsAt, card.endsAt, locale, zone)}
              </Text>
              <Text variant="button" weight="bold">
                {priced ? formatRupiah(card.total) : t('bookings.priceOnQuote')}
              </Text>
            </View>
          </View>
        </View>
        <TicketEdge />
        <Text variant="label" weight="semibold" style={[styles.line, { color: lineColor(card, line) }]}>
          {lineText(t, line)}
        </Text>
      </Pressable>
      {(buttons.length > 0 || actions.review === 'rating') && (
        <View style={styles.actions}>
          {actions.review === 'rating' ? (
            <View style={styles.split}>
              <Stars rating={actions.rating ?? 0} label={t('bookings.rated', { rating: actions.rating ?? 0 })} />
              <View style={styles.half}>{buttons[0]?.node}</View>
            </View>
          ) : buttons.length === 1 ? (
            <View style={styles.split}>
              <View style={styles.half} />
              <View style={styles.half}>{buttons[0]!.node}</View>
            </View>
          ) : (
            <ButtonBar buttons={buttons} />
          )}
        </View>
      )}
    </View>
  );
}

/** One card's bar widths in C04 My Bookings / Loading. */
export interface BookingCardBars {
  status: number;
  title: number;
  provider: number;
  time: number;
  price: number;
  line: number;
}

/**
 * The same ticket while it loads (put it inside a `Skeleton`): the date tile, title, provider, time,
 * price, status pill and status line as grey blocks; the tear line stays; the clock icon is left out.
 */
export function BookingCardSkeleton({ bars }: { bars: BookingCardBars }) {
  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <View style={[styles.tile, styles.tileSkeleton]}>
          <SkeletonText variant="micro" width={21} />
          <SkeletonText variant="h3" width={21} />
          <SkeletonText variant="micro" width={18} />
        </View>
        <View style={styles.body}>
          <View style={styles.titleRow}>
            <View style={styles.title}>
              <SkeletonText variant="bodyLg" width={bars.title} />
            </View>
            <SkeletonBlock width={bars.status} height={26} radius={13} />
          </View>
          <SkeletonText variant="label" width={bars.provider} />
          <View style={styles.whenRow}>
            <View style={styles.clockSpace} />
            <View style={styles.when}>
              <SkeletonText variant="label" width={bars.time} />
            </View>
            <SkeletonText variant="button" width={bars.price} />
          </View>
        </View>
      </View>
      <TicketEdge />
      <SkeletonText variant="label" width={bars.line} style={styles.line} />
    </View>
  );
}

function lineText(t: ReturnType<typeof useTranslation<'customer'>>['t'], line: CardLine): string {
  if (line.key === 'pending' && line.wait) {
    const { hours, minutes } = line.wait;
    const wait = hours >= 1 ? t('bookingDetail.wait.short', { hours }) : t('bookingDetail.wait.minutes', { minutes });
    return t('bookings.line.pending', { wait });
  }
  return t(`bookings.line.${line.key}`);
}

/** The status colour, grey while waiting on the provider (Figma: Pending and Requested lines are muted). */
const lineColor = (card: CustomerBookingCard, line: CardLine) => (line.muted ? colors.neutral.muted : colors.bookingStatus[card.status].fg);

/** The dashed tear line with a notch cut out of each side. */
function TicketEdge() {
  return (
    <View style={styles.edge}>
      <View style={[styles.notch, styles.notchLeft]} />
      <View style={styles.dash} />
      <View style={[styles.notch, styles.notchRight]} />
    </View>
  );
}

function Stars({ rating, label }: { rating: number; label: string }) {
  return (
    <View accessible accessibilityLabel={label} style={styles.stars}>
      {[1, 2, 3, 4, 5].map((n) => (
        <LineIcon key={n} name="star" size={18} color={n <= rating ? colors.amber.mid : colors.grey.disabled} fill={n <= rating ? colors.amber.mid : colors.grey.disabled} />
      ))}
    </View>
  );
}

const NOTCH = 20;

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white, overflow: 'hidden' },
  top: { flexDirection: 'row', gap: spacing[3] + 2, paddingHorizontal: spacing[4], paddingTop: spacing[4] },
  tile: { width: 52, height: 60, borderRadius: radius.md, borderWidth: 1, borderColor: colors.neutral.line, alignItems: 'center', overflow: 'hidden' },
  band: { alignSelf: 'stretch', backgroundColor: colors.brand.primary, alignItems: 'center', paddingVertical: 1 },
  month: { color: colors.neutral.white },
  tileSkeleton: { justifyContent: 'center', gap: 2 },
  clockSpace: { width: 16 },
  body: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing[2] },
  title: { flex: 1 },
  whenRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[1] + 1, marginTop: 2 },
  when: { flex: 1 },
  edge: { height: NOTCH, marginTop: spacing[3], flexDirection: 'row', alignItems: 'center' },
  dash: { flex: 1, borderTopWidth: 1, borderStyle: 'dashed', borderColor: colors.grey.disabled, marginHorizontal: spacing[1] },
  notch: { width: NOTCH, height: NOTCH, borderRadius: NOTCH / 2, backgroundColor: colors.neutral.bg, borderWidth: 1, borderColor: colors.neutral.line },
  notchLeft: { marginLeft: -NOTCH / 2 - 1 },
  notchRight: { marginRight: -NOTCH / 2 - 1 },
  line: { paddingHorizontal: spacing[4], paddingTop: spacing[1], paddingBottom: spacing[4] },
  actions: { paddingHorizontal: spacing[4], paddingBottom: spacing[4] },
  split: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  half: { flex: 1 },
  stars: { flex: 1, flexDirection: 'row', gap: 2 },
});
