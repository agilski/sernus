import { Skeleton, SkeletonBlock, SkeletonText } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { StyleSheet, View } from 'react-native';

/**
 * The messages while they load (C07 Chat / Loading): day pills, the booking card, a message from the
 * provider, a status update, your own message and another reply, with their times; header and
 * message bar stay real.
 */
export function ThreadSkeleton() {
  return (
    <Skeleton style={styles.list}>
      <SkeletonBlock width={83} height={24} radius={12} style={styles.centre} />
      <View style={styles.card}>
        <SkeletonBlock width={32} height={32} radius={16} />
        <View style={styles.cardText}>
          <SkeletonText variant="label" width={115} />
          <SkeletonText variant="label" width={230} />
          <SkeletonText variant="label" width={81} />
        </View>
      </View>
      <SkeletonText variant="caption" width={26} style={styles.centre} />
      <View style={styles.group}>
        <SkeletonText variant="caption" width={63} style={styles.name} />
        <View style={[styles.bubble, styles.theirs, { width: 284 }]}>
          <SkeletonText variant="button" width={230} />
        </View>
        <SkeletonText variant="caption" width={27} style={styles.name} />
      </View>
      <SkeletonBlock width={242} height={33} radius={radius.control} style={styles.centre} />
      <SkeletonText variant="caption" width={26} style={styles.centre} />
      <SkeletonBlock width={80} height={24} radius={12} style={styles.centre} />
      <View style={styles.group}>
        <SkeletonBlock width={257} height={40} radius={16} style={styles.mine} />
        <SkeletonText variant="caption" width={27} style={styles.mine} />
      </View>
      <View style={styles.group}>
        <SkeletonText variant="caption" width={86} style={styles.name} />
        <View style={[styles.bubble, styles.theirs, { width: 230 }]}>
          <SkeletonText variant="button" width={205} />
          <SkeletonText variant="button" width={45} />
        </View>
        <SkeletonText variant="caption" width={30} style={styles.name} />
      </View>
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, paddingHorizontal: spacing[4], paddingTop: spacing[4], gap: spacing[3] },
  centre: { alignSelf: 'center' },
  // The booking card sits 12 px further in than the messages.
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] + 2, marginHorizontal: spacing[3], padding: spacing[3] + 2, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white },
  cardText: { flex: 1, gap: spacing[1] },
  group: { gap: spacing[1] },
  name: { marginLeft: spacing[1] },
  bubble: { paddingHorizontal: spacing[3] + 2, paddingVertical: spacing[2] + 2, borderRadius: 16, borderWidth: 1, borderColor: colors.neutral.line },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.neutral.white },
  mine: { alignSelf: 'flex-end' },
});
