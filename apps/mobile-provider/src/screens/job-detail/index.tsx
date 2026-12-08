import { Id } from '@sernus/contracts';
import { colors, nativeFontFamily, spacing, typeScale } from '@sernus/ui-tokens';
import { StyleSheet, Text, View } from 'react-native';

import { jobDetailCopy } from './copy';

/**
 * Job detail: status updates (On the way → On progress → Finished), chat, photos.
 * `id` is the raw route param; it is validated here, at the screen boundary.
 */
export function JobDetailScreen({ id }: { id: unknown }) {
  const parsedId = Id.safeParse(id);

  if (!parsedId.success) {
    return (
      <View style={styles.container}>
        <Text style={styles.error}>{jobDetailCopy.invalidId}</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{jobDetailCopy.title(parsedId.data)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing[4], backgroundColor: colors.neutral[50] },
  title: {
    fontFamily: nativeFontFamily.semibold,
    fontSize: typeScale.title.size,
    lineHeight: typeScale.title.lineHeight,
    color: colors.neutral[900],
  },
  error: {
    fontFamily: nativeFontFamily.regular,
    fontSize: typeScale.body.size,
    lineHeight: typeScale.body.lineHeight,
    color: colors.status.danger,
  },
});
