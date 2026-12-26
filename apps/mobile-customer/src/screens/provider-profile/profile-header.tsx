import type { PublicProviderProfile } from '@sernus/contracts';
import { formatDateTime, formatTime, intlLocale, type Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { initialsOf } from '@/utils/initials';

/** The calendar date (YYYY-MM-DD) of an instant on a clock. */
const dayOn = (iso: string | Date, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

export interface ProfileHeaderProps {
  profile: PublicProviderProfile;
  /** Names of the cities it serves (the location line). */
  cities: string[];
  /** The picked address's name when it is outside the provider's cities ("From Office"). */
  outOfAreaAddress: string | null;
  locale: Locale;
  now: Date;
  onBack: () => void;
  onToggleSaved: () => void;
  onOpenHours: () => void;
}

/**
 * C02 Provider Profile top: the cover with back and save, the identity card (avatar, name, Verified,
 * rating, cities, today's hours and the next free slot), then the stats row (experience, distance).
 * Owner decided 2026-12-26: only what the API knows (no reply time, jobs done, on-time rate; no Share yet).
 */
export function ProfileHeader({ profile, cities, outOfAreaAddress, locale, now, onBack, onToggleSaved, onOpenHours }: ProfileHeaderProps) {
  const { t } = useTranslation('customer');
  const copy = 'providerProfile';
  const insets = useSafeAreaInsets();
  const { rating, openToday, timeZone } = profile;

  const nextFree = profile.nextFreeSlot
    ? dayOn(profile.nextFreeSlot, timeZone) === dayOn(now, timeZone)
      ? formatTime(profile.nextFreeSlot, locale, timeZone)
      : formatDateTime(profile.nextFreeSlot, locale, timeZone)
    : null;
  const km = profile.distanceMeters === null ? null : new Intl.NumberFormat(intlLocale(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(profile.distanceMeters / 1000);
  const distanceLabel = km === null ? t(`${copy}.noDistance`) : outOfAreaAddress ? t(`${copy}.awayFrom`, { address: outOfAreaAddress }) : t(`${copy}.away`);

  const stats = [
    ...(profile.yearsExperience !== null ? [{ value: t(`${copy}.years`, { count: profile.yearsExperience }), label: t(`${copy}.experience`) }] : []),
    { value: km === null ? '–' : t(`${copy}.km`, { km }), label: distanceLabel },
  ];

  return (
    <View>
      <View style={styles.cover}>
        {profile.photos.cover ? (
          <Image source={profile.photos.cover.url} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel={t(`${copy}.coverPhoto`, { provider: profile.name })} />
        ) : null}
        <View style={[styles.topBar, { top: insets.top + spacing[2] }]}>
          <RoundButton label={t(`${copy}.back`)} onPress={onBack} icon="back" />
          <RoundButton label={profile.saved ? t(`${copy}.saved`) : t(`${copy}.save`)} onPress={onToggleSaved} icon="heart" filled={profile.saved} />
        </View>
      </View>

      <View style={styles.identity}>
        <View style={styles.avatarRing}>
          {profile.photos.profile ? (
            <Image source={profile.photos.profile.thumbnailUrl ?? profile.photos.profile.url} style={styles.avatar} contentFit="cover" />
          ) : (
            <View style={styles.avatar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Text variant="h3" weight="bold" tone="brand">
                {initialsOf(profile.name)}
              </Text>
            </View>
          )}
        </View>
        <Text variant="h3" weight="bold" accessibilityRole="header" style={styles.name}>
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
        <View style={[styles.row, styles.line]}>
          {rating.average !== null && rating.count > 0 ? (
            <>
              <LineIcon name="star" size={16} color={colors.amber.mid} fill={colors.amber.mid} />
              <Text variant="label" weight="medium">
                {t(`${copy}.rating`, { average: new Intl.NumberFormat(intlLocale(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rating.average), count: rating.count })}
              </Text>
            </>
          ) : (
            <Text variant="label" tone="muted">
              {t(`${copy}.noReviews`)}
            </Text>
          )}
        </View>
        {cities.length > 0 ? (
          <View style={[styles.row, styles.line]}>
            <LineIcon name="pin" size={16} color={colors.neutral.muted} />
            <Text variant="label" tone="muted">
              {cities.join(', ')}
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
          {stats.map((s) => (
            <View key={s.label} style={styles.stat}>
              <Text variant="titleLg" weight="bold">
                {s.value}
              </Text>
              <Text variant="caption" tone="muted">
                {s.label}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

function RoundButton({ label, onPress, icon, filled = false }: { label: string; onPress: () => void; icon: 'back' | 'heart'; filled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4} style={styles.round}>
      <LineIcon name={icon} size={18} color={filled ? colors.red.solid : colors.neutral.ink} fill={filled ? colors.red.solid : 'none'} />
    </Pressable>
  );
}

const AVATAR = 72;

const styles = StyleSheet.create({
  cover: { height: 200, backgroundColor: colors.brand.primaryLight },
  topBar: { position: 'absolute', left: spacing[4], right: spacing[4], flexDirection: 'row', justifyContent: 'space-between' },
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
  name: { marginTop: spacing[3], marginLeft: AVATAR + spacing[4] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], flexWrap: 'wrap' },
  line: { marginTop: spacing[2] },
  verifiedMark: { width: 16, height: 16, borderRadius: 8, backgroundColor: colors.brand.primary, alignItems: 'center', justifyContent: 'center', marginLeft: AVATAR + spacing[4] },
  pill: { backgroundColor: colors.brand.primaryLight, borderRadius: radius.full, paddingHorizontal: spacing[2], paddingVertical: 2, marginLeft: spacing[2] },
  stats: { flexDirection: 'row', marginTop: spacing[3], borderTopWidth: 1, borderColor: colors.neutral.line, paddingTop: spacing[3] },
  stat: { flex: 1, alignItems: 'center' },
});
