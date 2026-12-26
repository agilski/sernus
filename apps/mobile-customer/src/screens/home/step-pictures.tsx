import { formatDate, formatTime, isLocale, type messages } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, formatRupiah } from '@sernus/ui-tokens';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Circle, G, Path, Polygon, Svg } from 'react-native-svg';

import { LineIcon } from '@/components/line-icon';

/**
 * The sample screens drawn in How it works (C01), placed on the frame's 236 × 112 grid. They are
 * pictures: hidden from screen readers, which read each step's title and line instead.
 */

const SAMPLE_DAY = '2025-11-14';
const at = (left: number, top: number, width?: number, height?: number): ViewStyle => ({ position: 'absolute', left, top, width, height });
const STAR = '30.0,16.0 32.6,22.4 39.5,22.9 34.3,27.4 35.9,34.1 30.0,30.5 24.1,34.1 25.7,27.4 20.5,22.9 27.4,22.4';

type SampleKey = keyof (typeof messages)['en']['customer']['home']['howItWorks']['sample'];

function useSample() {
  const { t, i18n } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  return {
    s: (key: SampleKey) => t(`home.howItWorks.sample.${key}`),
    time: (hhmm: string) => formatTime(`${SAMPLE_DAY}T${hhmm}:00Z`, locale, 'UTC'),
    day: formatDate(SAMPLE_DAY, locale),
    tc,
  };
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <View style={styles.frame} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {children}
    </View>
  );
}

function ProviderRow({ top, name, rating, price }: { top: number; name: string; rating: string; price: number }) {
  return (
    <View style={[styles.row, at(12, top, 212, 24)]}>
      <View style={styles.rowDot} />
      <Text variant="micro" weight="semibold" numberOfLines={1} style={styles.rowName}>
        {name}
      </Text>
      <LineIcon name="star" size={10} color={colors.amber.mid} fill={colors.amber.mid} strokeWidth={1} />
      <Text variant="micro" weight="semibold" tone="muted" style={styles.rowRating}>
        {rating}
      </Text>
      <Text variant="micro" weight="bold" tone="brand">
        {formatRupiah(price)}
      </Text>
    </View>
  );
}

export function FindPicture() {
  const { s } = useSample();
  return (
    <Frame>
      <View style={[styles.searchPill, at(12, 12, 212, 30)]}>
        <LineIcon name="search" size={14} color={colors.neutral.muted} />
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {s('search')}
        </Text>
      </View>
      <ProviderRow top={50} name={s('providerA')} rating="4.9" price={150_000} />
      <ProviderRow top={78} name={s('providerB')} rating="4.7" price={140_000} />
    </Frame>
  );
}

export function BookPicture() {
  const { s, time, day } = useSample();
  const slots = ['09:00', '10:30', '13:00', '15:30'];
  return (
    <Frame>
      <View style={[styles.service, at(12, 12, 212, 40)]}>
        <View style={styles.radio}>
          <View style={styles.radioDot} />
        </View>
        <View style={styles.serviceText}>
          <Text variant="caption" weight="bold" numberOfLines={1}>
            {s('service')}
          </Text>
          <Text variant="micro" tone="muted" numberOfLines={1}>
            {s('serviceMeta')}
          </Text>
        </View>
        <Text variant="caption" weight="bold">
          {formatRupiah(150_000)}
        </Text>
      </View>
      <Text variant="micro" weight="semibold" tone="muted" style={at(12, 58)}>
        {day}
      </Text>
      {slots.map((slot, i) => (
        <View key={slot} style={[styles.slot, i === 1 && styles.slotPicked, at(12 + 54 * i, 78, 48, 24)]}>
          <Text variant="micro" weight={i === 1 ? 'bold' : 'semibold'} style={i === 1 ? styles.onBrand : undefined}>
            {time(slot)}
          </Text>
        </View>
      ))}
    </Frame>
  );
}

export function TrackPicture() {
  const { s, tc, time } = useSample();
  return (
    <Frame>
      <Svg width={236} height={112} style={StyleSheet.absoluteFill}>
        <Path d="M0 70 C60 50 90 95 150 78 S220 40 236 48" fill="none" stroke={colors.neutral.white} strokeWidth={10} />
        <Path d="M40 0 C50 40 30 80 52 112" fill="none" stroke={colors.neutral.white} strokeWidth={7} />
        <Path d="M52 66 C90 82 120 84 150 78 S186 54 196 46" fill="none" stroke={colors.brand.primary} strokeWidth={3.5} strokeLinecap="round" />
        <Circle cx={52} cy={66} r={9} fill={colors.neutral.white} stroke={colors.brand.primary} strokeWidth={3} />
        <G transform="translate(184,18) scale(1.08333)" fill="none" stroke={colors.neutral.ink} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z" fill={colors.brand.primaryMid} />
          <Circle cx={12} cy={9.5} r={2.5} />
        </G>
      </Svg>
      <View style={[styles.techPill, at(12, 10, 128, 26)]}>
        <View style={styles.techAvatar}>
          <Text variant="micro" weight="bold" tone="brand">
            {s('technician').charAt(0)}
          </Text>
        </View>
        <Text variant="micro" weight="semibold" numberOfLines={1}>
          {s('technician')}
        </Text>
      </View>
      <View style={[styles.statusPill, at(12, 80, undefined, 22)]}>
        <Text variant="micro" weight="semibold" style={styles.onTheWay}>
          {tc('bookingStatus.on_the_way')}
        </Text>
      </View>
      <Text variant="micro" weight="bold" style={at(118, 84)}>
        {time('10:20')}
      </Text>
    </Frame>
  );
}

export function PayPicture() {
  const { s } = useSample();
  return (
    <Frame>
      <View style={[styles.invoice, at(12, 10, 212, 62)]}>
        <View style={styles.line}>
          <Text variant="micro" tone="muted">
            {s('lineA')}
          </Text>
          <Text variant="micro" tone="muted">
            {formatRupiah(150_000)}
          </Text>
        </View>
        <View style={styles.line}>
          <Text variant="micro" tone="muted">
            {s('lineB')}
          </Text>
          <Text variant="micro" tone="muted">
            {formatRupiah(100_000)}
          </Text>
        </View>
        <View style={[styles.line, styles.totalLine]}>
          <Text variant="micro" weight="bold">
            {s('total')}
          </Text>
          <Text variant="caption" weight="bold">
            {formatRupiah(250_000)}
          </Text>
        </View>
      </View>
      <View style={[styles.chips, at(12, 80)]}>
        {(['bank', 'qris', 'cash'] as const).map((key, i) => (
          <View key={key} style={[styles.chip, i === 0 && styles.chipPicked]}>
            <Text variant="micro" weight="semibold" style={i === 0 ? styles.onBrand : undefined}>
              {s(key)}
            </Text>
          </View>
        ))}
      </View>
    </Frame>
  );
}

export function RatePicture() {
  const { s } = useSample();
  return (
    <Frame>
      <Svg width={150} height={40} style={at(0, 0)}>
        {[0, 1, 2, 3, 4].map((i) => (
          <Polygon key={i} points={STAR} fill={colors.amber.mid} transform={`translate(${26 * i},0)`} />
        ))}
      </Svg>
      <Text variant="micro" weight="semibold" tone="muted" style={at(166, 19)}>
        {s('stars')}
      </Text>
      <View style={[styles.reviewBox, at(12, 44, 212, 30)]}>
        <Text variant="micro" numberOfLines={1}>
          {s('review')}
        </Text>
      </View>
      <View style={[styles.post, at(12, 80, 212, 24)]}>
        <Text variant="micro" weight="bold" style={styles.onBrand}>
          {s('post')}
        </Text>
      </View>
    </Frame>
  );
}

const white = { backgroundColor: colors.neutral.white } as const;
const outlined = { borderWidth: 1, borderColor: colors.neutral.line } as const;

const styles = StyleSheet.create({
  frame: { width: 236, height: 112, borderRadius: 12, backgroundColor: colors.brand.primaryLight, overflow: 'hidden' },
  searchPill: { ...white, ...outlined, borderRadius: 15, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  row: { ...white, borderRadius: 8, flexDirection: 'row', alignItems: 'center', paddingLeft: 7, paddingRight: 8 },
  rowDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.brand.primaryLight, marginRight: 7 },
  rowName: { flex: 1 },
  rowRating: { marginLeft: 3, marginRight: 16 },
  service: { ...white, borderRadius: 10, borderWidth: 1, borderColor: colors.brand.primary, flexDirection: 'row', alignItems: 'center', paddingLeft: 10, paddingRight: 10, gap: 8 },
  radio: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.5, borderColor: colors.brand.primary, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.brand.primary },
  serviceText: { flex: 1 },
  slot: { ...white, ...outlined, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  slotPicked: { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
  onBrand: { color: colors.neutral.white },
  techPill: { ...white, borderRadius: 13, flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 5 },
  techAvatar: { width: 16, height: 16, borderRadius: 8, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center' },
  statusPill: { borderRadius: 11, backgroundColor: colors.brand.primarySoft, paddingHorizontal: 8, justifyContent: 'center' },
  onTheWay: { color: colors.bookingStatus.on_the_way.fg },
  invoice: { ...white, borderRadius: 10, paddingHorizontal: 10, paddingTop: 6, gap: 2 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalLine: { borderTopWidth: 1, borderTopColor: colors.neutral.line, marginTop: 2, paddingTop: 3 },
  chips: { flexDirection: 'row', gap: 6 },
  chip: { ...white, ...outlined, height: 22, borderRadius: 11, paddingHorizontal: 8, justifyContent: 'center' },
  chipPicked: { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
  reviewBox: { ...white, ...outlined, borderRadius: 8, justifyContent: 'center', paddingHorizontal: 10 },
  post: { borderRadius: 12, backgroundColor: colors.brand.primary, alignItems: 'center', justifyContent: 'center' },
});
