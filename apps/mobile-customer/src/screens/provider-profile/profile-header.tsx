import type { PublicPhoto, PublicProviderProfile } from '@sernus/contracts';
import { formatDateTime, formatTime, intlLocale, type Locale } from '@sernus/i18n';
import { SkeletonBlock, SkeletonText, Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { Image } from 'expo-image';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { initialsOf } from '@/utils/initials';

/** The calendar date (YYYY-MM-DD) of an instant on a clock. */
const dayOn = (iso: string | Date, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

/** At most this many dots under the photos; with more photos the active dot moves along proportionally. */
const MAX_DOTS = 5;

export interface ProfileHeaderProps {
  profile: PublicProviderProfile;
  /** The provider's own city, already named ("Jakarta"); null hides the location line. */
  city: string | null;
  /** The picked address's name when it is outside the provider's cities ("From Office"). */
  outOfAreaAddress: string | null;
  locale: Locale;
  now: Date;
  onBack: () => void;
  onShare: () => void;
  onToggleSaved: () => void;
  onOpenHours: () => void;
  onOpenGallery: () => void;
}

/**
 * C02 Provider Profile top (owner decided 2027-02-13): the gallery as a swipe carousel with back,
 * Share and Save over it (a plain band without photos), then the identity card (avatar over the
 * photos' edge, name, Verified, rating, the provider's own city, today's hours and the next free
 * slot) and the four stats: Jobs done, Experience, On-time rate and distance.
 */
export function ProfileHeader({ profile, city, outOfAreaAddress, locale, now, onBack, onShare, onToggleSaved, onOpenHours, onOpenGallery }: ProfileHeaderProps) {
  const { t } = useTranslation('customer');
  const copy = 'providerProfile';
  const insets = useSafeAreaInsets();
  const { rating, openToday, timeZone } = profile;
  const number = (value: number, digits = 0) => new Intl.NumberFormat(intlLocale(locale), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);

  const nextFree = profile.nextFreeSlot
    ? dayOn(profile.nextFreeSlot, timeZone) === dayOn(now, timeZone)
      ? formatTime(profile.nextFreeSlot, locale, timeZone)
      : formatDateTime(profile.nextFreeSlot, locale, timeZone)
    : null;
  const none = t(`${copy}.noValue`);
  const distanceLabel = profile.distanceMeters === null ? t(`${copy}.noDistance`) : outOfAreaAddress ? t(`${copy}.awayFrom`, { address: outOfAreaAddress }) : t(`${copy}.away`);

  const stats = [
    { key: 'jobs', value: profile.jobsDone > 0 ? number(profile.jobsDone) : t(`${copy}.newProvider`), label: t(`${copy}.jobsDone`) },
    { key: 'experience', value: profile.yearsExperience !== null ? t(`${copy}.years`, { count: profile.yearsExperience }) : none, label: t(`${copy}.experience`) },
    { key: 'onTime', value: profile.onTimeRate !== null ? t(`${copy}.onTimeValue`, { rate: profile.onTimeRate }) : none, label: t(`${copy}.onTimeRate`) },
    { key: 'distance', value: profile.distanceMeters === null ? none : t(`${copy}.km`, { km: number(profile.distanceMeters / 1000, 1) }), label: distanceLabel },
  ];

  return (
    <View>
      <View style={styles.photos}>
        {profile.photos.gallery.length > 0 ? <PhotoCarousel photos={profile.photos.gallery} provider={profile.name} onOpen={onOpenGallery} /> : null}
        <View style={[styles.topBar, { top: insets.top + spacing[2] }]}>
          <RoundButton label={t(`${copy}.back`)} onPress={onBack} icon="back" />
          <View style={styles.topRight}>
            <RoundButton label={t(`${copy}.share`)} onPress={onShare} icon="share" />
            <RoundButton label={profile.saved ? t(`${copy}.saved`) : t(`${copy}.save`)} onPress={onToggleSaved} icon="heart" filled={profile.saved} />
          </View>
        </View>
      </View>

      <View style={styles.identity}>
        <View style={styles.avatarRing}>
          {profile.photos.profile ? (
            <Image source={profile.photos.profile.thumbnailUrl ?? profile.photos.profile.url} style={styles.avatar} contentFit="cover" />
          ) : (
            <View style={styles.avatar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Text variant="h2" weight="bold" tone="brand">
                {initialsOf(profile.name)}
              </Text>
            </View>
          )}
        </View>
        <View style={styles.nameBlock}>
          <Text variant="h2" weight="bold" accessibilityRole="header">
            {profile.name}
          </Text>
          <View style={styles.row}>
            <View style={styles.verifiedMark}>
              <LineIcon name="check" size={12} color={colors.neutral.white} strokeWidth={3} />
            </View>
            <Text variant="label" weight="bold" tone="brand">
              {t(`${copy}.verified`)}
            </Text>
          </View>
        </View>
        <View style={[styles.row, styles.line]}>
          {rating.average !== null && rating.count > 0 ? (
            <>
              <LineIcon name="star" size={16} color={colors.amber.mid} fill={colors.amber.mid} />
              <Text variant="label" weight="medium">
                {t(`${copy}.rating`, { average: number(rating.average, 1), count: rating.count })}
              </Text>
            </>
          ) : (
            <Text variant="label" tone="muted">
              {t(`${copy}.noReviews`)}
            </Text>
          )}
        </View>
        {city ? (
          <View style={[styles.row, styles.line]}>
            <LineIcon name="pin" size={16} color={colors.neutral.muted} />
            <Text variant="label" tone="muted">
              {t(`${copy}.cityLine`, { city })}
            </Text>
          </View>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel={t(`${copy}.seeHours`)} onPress={onOpenHours} style={[styles.row, styles.line]}>
          <LineIcon name="clock" size={16} color={openToday && profile.openNow ? colors.availability.open : colors.availability.closed} />
          <Text variant="label" weight="semibold" style={{ color: openToday && profile.openNow ? colors.availability.open : colors.availability.closed }}>
            {openToday && profile.openNow ? t(`${copy}.open`) : t(`${copy}.closed`)}
          </Text>
          <Text variant="label" tone="muted">
            {openToday ? t(`${copy}.hoursToday`, { opens: openToday.opens, closes: openToday.closes }) : t(`${copy}.closedToday`)}
          </Text>
          <LineIcon name="chevronDown" size={14} color={colors.neutral.muted} />
          {nextFree ? (
            <View style={styles.pill}>
              <Text variant="micro" weight="semibold" tone="brand">
                {t(`${copy}.nextFree`, { time: nextFree })}
              </Text>
            </View>
          ) : null}
        </Pressable>

        <View style={styles.stats}>
          {stats.map((s, i) => (
            <View key={s.key} style={[styles.stat, i > 0 && styles.statDivided]}>
              <Text variant="titleLg" weight="bold">
                {s.value}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {s.label}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

/** The gallery across the top: one photo per page, dots and an "N / M" counter; a tap opens the gallery. */
function PhotoCarousel({ photos, provider, onOpen }: { photos: PublicPhoto[]; provider: string; onOpen: () => void }) {
  const { t } = useTranslation('customer');
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const page = e.nativeEvent.layoutMeasurement.width || width;
    setIndex(Math.min(photos.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.x / page))));
  };
  const dots = Math.min(photos.length, MAX_DOTS);
  const activeDot = photos.length <= 1 ? 0 : Math.round((index * (dots - 1)) / (photos.length - 1));

  return (
    <>
      <FlatList
        testID="photo-carousel"
        data={photos}
        keyExtractor={(p) => p.id}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={settle}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        renderItem={({ item, index: i }) => (
          <Pressable accessibilityRole="button" accessibilityLabel={t('providerProfile.photoOf', { index: i + 1, count: photos.length, provider })} onPress={onOpen} style={{ width, height: PHOTOS_HEIGHT }}>
            <Image source={item.url} style={StyleSheet.absoluteFill} contentFit="cover" />
          </Pressable>
        )}
      />
      {dots > 1 ? (
        <View style={styles.dots} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {Array.from({ length: dots }, (_, i) => (
            <View key={i} style={[styles.dot, i === activeDot && styles.dotActive]} />
          ))}
        </View>
      ) : null}
      <View style={styles.counter} pointerEvents="none">
        <Text variant="caption" weight="semibold" style={styles.counterText}>
          {t('providerProfile.photoCounter', { index: index + 1, count: photos.length })}
        </Text>
      </View>
    </>
  );
}

/** Each stat's value and label bars in C02 Provider Profile / Loading. */
const SKELETON_STATS = [
  [33, 56],
  [40, 61],
  [36, 71],
  [55, 30],
];

/**
 * The header while the profile loads (put it inside a `Skeleton`): the photo area, avatar, name,
 * Verified, category, city, hours and the four stats as grey blocks.
 */
export function ProfileHeaderSkeleton() {
  return (
    <View>
      <SkeletonBlock width="100%" height={PHOTOS_HEIGHT} />
      <View style={styles.identity}>
        <View style={styles.avatarRing}>
          <SkeletonBlock width={AVATAR} height={AVATAR} radius={AVATAR / 2} />
        </View>
        <View style={styles.nameBlock}>
          <SkeletonText variant="h2" width={152} />
          <View style={styles.row}>
            <SkeletonBlock width={16} height={16} radius={8} />
            <SkeletonText variant="label" width={47} />
          </View>
        </View>
        <SkeletonText variant="label" width={101} style={styles.line} />
        <View style={[styles.row, styles.line]}>
          <SkeletonText variant="label" width={107} />
        </View>
        <View style={[styles.row, styles.line]}>
          <SkeletonText variant="label" width={32} />
          <SkeletonText variant="label" width={128} />
          <SkeletonBlock width={94} height={19} radius={9.5} style={styles.pillSkeleton} />
        </View>
        <View style={styles.stats}>
          {SKELETON_STATS.map(([value, label], i) => (
            <View key={i} style={[styles.stat, i > 0 && styles.statDivided]}>
              <SkeletonText variant="titleLg" width={value!} />
              <SkeletonText variant="caption" width={label!} />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

/** The back button over the photo area while the profile loads. */
export function ProfileBackButton({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation('customer');
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.topBar, { top: insets.top + spacing[2] }]}>
      <RoundButton label={t('providerProfile.back')} onPress={onBack} icon="back" />
    </View>
  );
}

function RoundButton({ label, onPress, icon, filled = false }: { label: string; onPress: () => void; icon: 'back' | 'heart' | 'share'; filled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4} style={styles.round}>
      <LineIcon name={icon} size={18} color={filled ? colors.red.solid : colors.neutral.ink} fill={filled ? colors.red.solid : 'none'} />
    </Pressable>
  );
}

const AVATAR = 72;
/** Figma C02: the carousel is 260 px tall; the identity card's top edge runs through the avatar's middle. */
const PHOTOS_HEIGHT = 260;

const styles = StyleSheet.create({
  photos: { height: PHOTOS_HEIGHT, backgroundColor: colors.brand.primaryLight },
  topBar: { position: 'absolute', left: spacing[4], right: spacing[4], flexDirection: 'row', justifyContent: 'space-between' },
  topRight: { flexDirection: 'row', gap: spacing[2] },
  round: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.neutral.white,
    borderWidth: 1,
    borderColor: colors.neutral.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dots: { position: 'absolute', bottom: spacing[3] + AVATAR / 2 - spacing[6], left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: spacing[1] + 2 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.neutral.white, opacity: 0.7 },
  dotActive: { width: 16, opacity: 1 },
  counter: { position: 'absolute', right: spacing[4], bottom: spacing[6], backgroundColor: colors.neutral.ink, borderRadius: radius.full, paddingHorizontal: spacing[3], paddingVertical: spacing[1] },
  counterText: { color: colors.neutral.white },
  identity: { backgroundColor: colors.neutral.white, borderBottomWidth: 1, borderColor: colors.neutral.line, paddingHorizontal: spacing[4], paddingBottom: spacing[3] },
  avatarRing: {
    position: 'absolute',
    top: -(AVATAR / 2 + 4),
    left: spacing[4],
    width: AVATAR + 8,
    height: AVATAR + 8,
    borderRadius: (AVATAR + 8) / 2,
    backgroundColor: colors.neutral.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  nameBlock: { marginTop: spacing[3], marginLeft: AVATAR + spacing[4], gap: spacing[1] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], flexWrap: 'wrap' },
  line: { marginTop: spacing[2] },
  verifiedMark: { width: 16, height: 16, borderRadius: 8, backgroundColor: colors.brand.primary, alignItems: 'center', justifyContent: 'center' },
  pillSkeleton: { marginLeft: spacing[2] },
  pill: { backgroundColor: colors.brand.primaryLight, borderRadius: radius.full, paddingHorizontal: spacing[2], paddingVertical: 2, marginLeft: spacing[2] },
  stats: { flexDirection: 'row', marginTop: spacing[3], borderTopWidth: 1, borderColor: colors.neutral.line, paddingTop: spacing[3] },
  stat: { flex: 1, alignItems: 'center' },
  statDivided: { borderLeftWidth: 1, borderColor: colors.neutral.line },
});
