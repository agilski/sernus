import { Skeleton, SkeletonBlock, SkeletonText } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** The two text bars of each details row (date, address, services), beside the row's icon space. */
const ROWS = [
  [111, 120],
  [124, 93],
  [82, 51],
];

/**
 * The booking while it loads (C03 Booking Detail / Loading): the status banner, the progress card with
 * its six steps, the details card (provider, rows, total) and the two bottom buttons as grey blocks;
 * the back button stays real above it.
 */
export function DetailSkeleton() {
  const insets = useSafeAreaInsets();
  return (
    <Skeleton style={styles.screen}>
      <View style={styles.scroll}>
        <SkeletonBlock width="100%" height={56} radius={radius.card} />
        <View style={styles.card}>
          <SkeletonText variant="label" width={60} />
          <SkeletonText variant="button" width={51} />
          <View style={styles.steps}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <SkeletonBlock key={i} width={undefined} height={4} radius={2} style={styles.step} />
            ))}
          </View>
          <SkeletonText variant="label" width={74} />
        </View>
        <View style={styles.card}>
          <View style={styles.provider}>
            <SkeletonBlock width={40} height={40} radius={20} />
            <View style={styles.flex}>
              <SkeletonText variant="button" width={104} />
              <SkeletonText variant="label" width={50} />
            </View>
          </View>
          <View style={styles.divider} />
          {ROWS.map(([first, second], i) => (
            <View key={i} style={styles.row}>
              <View style={styles.iconSpace} />
              <View style={styles.flex}>
                <SkeletonText variant="button" width={first!} />
                <SkeletonText variant="label" width={second!} />
              </View>
            </View>
          ))}
          <View style={styles.divider} />
          <View style={styles.row}>
            <View style={styles.iconSpace} />
            <View style={styles.flex}>
              <SkeletonText variant="button" width={98} />
            </View>
            <SkeletonText variant="title" width={90} />
          </View>
        </View>
      </View>
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing[4] }]}>
        <SkeletonBlock width={undefined} height={48} radius={radius.control} style={styles.flex} />
        <SkeletonBlock width={undefined} height={48} radius={radius.control} style={styles.flex} />
      </View>
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flex: 1, padding: spacing[4], gap: spacing[3] },
  card: { padding: spacing[4], gap: spacing[2], borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white },
  steps: { flexDirection: 'row', gap: 3, marginVertical: spacing[1] },
  step: { flex: 1 },
  provider: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  divider: { height: 1, backgroundColor: colors.neutral.line, marginVertical: spacing[1] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingVertical: spacing[1] },
  iconSpace: { width: 40 },
  flex: { flex: 1 },
  footer: { flexDirection: 'row', gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: spacing[4], backgroundColor: colors.neutral.white, borderTopWidth: 1, borderTopColor: colors.neutral.line },
});
