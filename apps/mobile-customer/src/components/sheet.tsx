import { Button, ButtonBar, Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { BottomSheet } from './bottom-sheet';

export interface SheetAction {
  label: string;
  onPress: () => void;
  /** `danger` draws the main action filled red (Log out, Delete account). */
  variant?: 'primary' | 'danger';
  loading?: boolean;
  /** Greyed until the sheet has what it needs (a reason, a new time). */
  disabled?: boolean;
}

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  body?: string;
  /** Fields or banners between the text and the buttons. */
  children?: ReactNode;
  /** The main button; without one the sheet has only the other button (Close). */
  main?: SheetAction;
  /** The other button, usually Cancel or Close: it closes the sheet. */
  other: { label: string };
}

/** A confirm sheet as the C08 frames draw it (title, grey text, then the button pair), on @expo/ui's BottomSheet. */
export function Sheet({ open, onClose, title, body, children, main, other }: SheetProps) {
  return (
    <BottomSheet isPresented={open} onDismiss={onClose} containerColor={colors.neutral.white}>
      <View style={styles.content}>
        <Text variant="h3" weight="bold" accessibilityRole="header">
          {title}
        </Text>
        {body && (
          <Text tone="muted" style={styles.body}>
            {body}
          </Text>
        )}
        {children && <View style={styles.fields}>{children}</View>}
        <View style={styles.buttons}>
          {main ? (
            <ButtonBar
              buttons={[
                { key: 'main', role: 'main', node: <Button label={main.label} variant={main.variant ?? 'primary'} onPress={main.onPress} loading={main.loading} disabled={main.disabled} /> },
                { key: 'other', role: 'other', node: <Button label={other.label} variant="secondary" onPress={onClose} /> },
              ]}
            />
          ) : (
            <Button label={other.label} variant="secondary" onPress={onClose} />
          )}
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing[5], paddingTop: spacing[4], paddingBottom: spacing[6] },
  body: { marginTop: spacing[2] },
  fields: { marginTop: spacing[5], gap: spacing[4] },
  buttons: { marginTop: spacing[6] },
});
