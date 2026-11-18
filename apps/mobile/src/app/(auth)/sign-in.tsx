import { colors, spacing } from '@sernus/ui-tokens';
import { StyleSheet, Text, View } from 'react-native';

/** Email OTP sign-in for technicians. */
export default function SignInScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Sernus Teknisi</Text>
      <Text style={styles.body}>Masuk dengan kode OTP dari email.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: spacing[6], backgroundColor: colors.neutral[0] },
  title: { fontFamily: 'Figtree_700Bold', fontSize: 28, color: colors.brand.teal },
  body: { fontFamily: 'Figtree_400Regular', fontSize: 16, color: colors.neutral[700], marginTop: spacing[2] },
});
