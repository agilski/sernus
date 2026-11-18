import { colors, spacing } from '@sernus/ui-tokens';
import { StyleSheet, Text, View } from 'react-native';

/** Bookings assigned to the signed-in technician. */
export default function JobsScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.empty}>Belum ada pekerjaan yang ditugaskan.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing[4], backgroundColor: colors.neutral[50] },
  empty: { fontFamily: 'Figtree_400Regular', color: colors.neutral[500] },
});
