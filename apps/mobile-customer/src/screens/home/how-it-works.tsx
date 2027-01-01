import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { DuoIcon, type DuoIconName } from '@/components/duo-icon';

import { BookPicture, FindPicture, PayPicture, RatePicture, TrackPicture } from './step-pictures';

type Step = Extract<DuoIconName, 'find' | 'book' | 'track' | 'pay' | 'rate'>;
const STEPS: { key: Step; Picture: ComponentType }[] = [
  { key: 'find', Picture: FindPicture },
  { key: 'book', Picture: BookPicture },
  { key: 'track', Picture: TrackPicture },
  { key: 'pay', Picture: PayPicture },
  { key: 'rate', Picture: RatePicture },
];

const CARD_WIDTH = 268;
const GAP = spacing[3];

/** C01 How it works: five step cards that follow the finger and snap (a flick moves one card), with "1 of 5" and dots. */
export function HowItWorks() {
  const { t } = useTranslation('customer');
  const [current, setCurrent] = useState(0);
  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => setCurrent(Math.max(0, Math.min(STEPS.length - 1, Math.round(e.nativeEvent.contentOffset.x / (CARD_WIDTH + GAP)))));

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text variant="title" weight="bold" accessibilityRole="header">
          {t('home.howItWorks.title')}
        </Text>
        <Text variant="caption" weight="semibold" tone="muted">
          {t('home.howItWorks.counter', { current: current + 1, total: STEPS.length })}
        </Text>
      </View>
      <ScrollView
        testID="how-it-works"
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={CARD_WIDTH + GAP}
        disableIntervalMomentum
        decelerationRate="fast"
        contentContainerStyle={styles.track}
        onMomentumScrollEnd={settle}
      >
        {STEPS.map(({ key, Picture }, i) => (
          <View key={key} style={styles.card} accessible accessibilityLabel={[t('home.howItWorks.step', { n: i + 1 }), t(`home.howItWorks.${key}.title`), t(`home.howItWorks.${key}.body`)].join(', ')}>
            <Picture />
            <View style={styles.stepRow}>
              <DuoIcon name={key} size={36} />
              <View style={styles.pill}>
                <Text variant="micro" weight="semibold" tone="brand">
                  {t('home.howItWorks.step', { n: i + 1 })}
                </Text>
              </View>
            </View>
            <Text variant="bodyLg" weight="bold">
              {t(`home.howItWorks.${key}.title`)}
            </Text>
            <Text variant="caption" tone="muted">
              {t(`home.howItWorks.${key}.body`)}
            </Text>
          </View>
        ))}
      </ScrollView>
      <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {STEPS.map(({ key }, i) => (
          <View key={key} style={[styles.dot, i === current && styles.dotOn]} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingTop: spacing[6], gap: spacing[3] },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: spacing[4] },
  track: { paddingHorizontal: spacing[4], gap: GAP },
  card: {
    width: CARD_WIDTH,
    padding: spacing[4],
    gap: spacing[1],
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.neutral.line,
    backgroundColor: colors.neutral.white,
  },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], marginTop: spacing[2], marginBottom: spacing[1] },
  pill: { borderRadius: radius.full, backgroundColor: colors.brand.primarySoft, paddingHorizontal: spacing[3], paddingVertical: 3 },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.grey.disabled },
  dotOn: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.brand.primary },
});
