import type { ProviderCard as Card } from '@sernus/contracts';
import { formatDate, formatTime, intlLocale, isLocale, type Locale } from '@sernus/i18n';
import { SkeletonBlock, Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import { Image } from 'expo-image';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { cardLabel, type CardLabel } from '@/utils/availability-label';

export interface ProviderCardProps {
  card: Card;
  /** The category name ("AC"), the card's second line. */
  categoryName: string;
  /** A When is picked: the label counts slots in that window. */
  whenPicked: boolean;
  now: Date;
  onPress: () => void;
  onToggleSaved: () => void;
}

const DOT: Record<CardLabel['tone'], string> = {
  open: colors.availability.open,
  soon: colors.availability.closesSoon,
  closed: colors.availability.closed,
  quote: colors.brand.primary,
};

/** C02 provider card: photo with the availability label and the heart, name, category, rating · distance, price. */
export function ProviderCard({ card, categoryName, whenPicked, now, onPress, onToggleSaved }: ProviderCardProps) {
  const { t, i18n } = useTranslation('customer');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const label = cardLabel(card, whenPicked, now);
  const labelText = labelCopy(label, t, locale, card.timeZone);
  const greyed = !card.available && card.serviceTypes.includes('standard');
  const photo = card.leadPhoto?.thumbnailUrl ?? card.leadPhoto?.url;
  const km = card.distanceMeters === null ? null : new Intl.NumberFormat(intlLocale(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(card.distanceMeters / 1000);
  const distance = km === null ? t('providers.card.distanceUnknown') : t('providers.card.km', { km });
  const price = card.fromPrice === null ? t('providers.card.priceByQuote') : t('providers.card.from', { price: formatRupiah(card.fromPrice) });

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[card.name, categoryName, labelText].join(', ')} onPress={onPress} style={[styles.card, greyed && styles.greyed]}>
      <View style={styles.photo}>
        {photo && <Image source={photo} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} />}
        <View style={styles.label}>
          <View style={[styles.dot, { backgroundColor: DOT[label.tone] }]} />
          <Text variant="micro" weight="bold">
            {labelText}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(card.saved ? 'providers.card.unsave' : 'providers.card.save', { name: card.name })}
          accessibilityState={{ selected: card.saved }}
          onPress={onToggleSaved}
          hitSlop={spacing[2]}
          style={styles.heart}
        >
          <LineIcon name="heart" size={16} color={colors.brand.primary} fill={card.saved ? colors.brand.primary : 'none'} strokeWidth={1.8} />
        </Pressable>
      </View>
      <View style={styles.body}>
        <Text weight="bold" numberOfLines={1}>
          {card.name}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {categoryName}
        </Text>
        <View style={styles.meta}>
          {card.rating.average !== null && (
            <>
              <LineIcon name="star" size={12} color={colors.amber.mid} fill={colors.amber.mid} strokeWidth={1} />
              <Text variant="caption" weight="semibold">
                {card.rating.average.toFixed(1)}
              </Text>
            </>
          )}
          <Text variant="caption" tone="muted" numberOfLines={1} style={styles.distance}>
            {card.rating.average !== null ? t('providers.card.afterRating', { text: distance }) : distance}
          </Text>
        </View>
        <Text variant="label" weight="bold" style={styles.price}>
          {price}
        </Text>
      </View>
    </Pressable>
  );
}

/** The label's words: the client picks them from the card's facts, so the API sends no copy. */
export function labelCopy(label: CardLabel, t: TFunction<'customer'>, locale: Locale, timeZone: string): string {
  switch (label.kind) {
    case 'quoteOnly':
      return t('providers.label.quoteOnly');
    case 'today':
      return t('providers.label.today');
    case 'tomorrow':
      return t('providers.label.tomorrow');
    case 'next':
      return t('providers.label.next', { date: formatDate(label.date, locale) });
    case 'full':
      return t('providers.label.full');
    case 'noSlots':
      return t('providers.label.noSlots');
    case 'lastSlot':
      return t('providers.label.lastSlot');
    case 'slots':
      return t('providers.label.slots', { count: label.count });
    case 'from':
      return t('providers.label.from', { time: formatTime(label.time, locale, timeZone) });
  }
}

/**
 * The same card while it loads (put it inside a `Skeleton`): the photo band, name, category, rating
 * and availability as grey blocks (C02 Results – Loading; Home's featured cards too).
 */
export function ProviderCardSkeleton() {
  return (
    <View testID="card-skeleton" style={[styles.card, styles.skeletonCard]}>
      <SkeletonBlock width="100%" height={96} />
      <View style={styles.skeletonBody}>
        <SkeletonBlock width={106} height={12} radius={6} />
        <SkeletonBlock width={51} height={10} radius={5} />
        <SkeletonBlock width={77} height={10} radius={5} />
        <SkeletonBlock width={94} height={12} radius={6} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, overflow: 'hidden' },
  greyed: { opacity: 0.55 },
  skeletonCard: { minHeight: 200 },
  skeletonBody: { padding: spacing[3], gap: spacing[2] + 2 },
  photo: { height: 96, backgroundColor: colors.brand.primaryLight },
  label: {
    position: 'absolute',
    top: spacing[2],
    left: spacing[2],
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 22,
    paddingHorizontal: spacing[2],
    borderRadius: radius.full,
    backgroundColor: colors.neutral.white,
  },
  dot: { width: 7, height: 7, borderRadius: radius.full },
  heart: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 28,
    height: 28,
    borderRadius: radius.full,
    backgroundColor: colors.neutral.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { paddingHorizontal: spacing[3], paddingTop: spacing[3], paddingBottom: spacing[3], gap: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], marginTop: spacing[1] },
  distance: { flexShrink: 1 },
  price: { marginTop: spacing[1] },
});
