import { Text, type TextVariant } from '@sernus/mobile-ui';
import { spacing } from '@sernus/ui-tokens';
import { Pressable } from 'react-native';

/** Bold Very Peri text that does something (Create account, Send by SMS, Change number). */
export function TextLink({ label, onPress, variant = 'body' }: { label: string; onPress: () => void; variant?: TextVariant }) {
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={onPress} hitSlop={spacing[2]}>
      <Text variant={variant} weight="bold" tone="brand">
        {label}
      </Text>
    </Pressable>
  );
}
