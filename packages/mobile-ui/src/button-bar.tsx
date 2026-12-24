import { spacing } from '@sernus/ui-tokens';
import { useState, type ReactElement } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { arrangeButtons, type BarButton } from './button-order.js';

export interface ButtonBarProps {
  /** The buttons in any order: the bar orders them by role (design.md → Button order). */
  buttons: BarButton<ReactElement>[];
}

const GAP = spacing[3];
const widthOf = (event: LayoutChangeEvent) => event.nativeEvent.layout.width;

/**
 * Two or three buttons that belong together (dialogs, sheets, bottom bars, cards). A pair sits side by
 * side when both buttons fit in half the width, measured from a hidden copy at their own width;
 * otherwise, and always for three, they stack. Hidden (from screen readers too) until measured, so
 * it never jumps from a stack to a row.
 */
export function ButtonBar({ buttons }: ButtonBarProps) {
  const [width, setWidth] = useState<number | null>(null);
  const [natural, setNatural] = useState<Partial<Record<string, number>>>({});
  const bar = arrangeButtons(buttons, { width, gap: GAP, natural });
  const measured = buttons.length !== 2 || (width !== null && buttons.every((b) => natural[b.key] !== undefined));
  const row = bar.direction === 'row';

  return (
    <View
      testID="button-bar"
      onLayout={(e) => setWidth(widthOf(e))}
      accessibilityElementsHidden={!measured}
      importantForAccessibility={measured ? 'auto' : 'no-hide-descendants'}
      style={[styles.bar, { flexDirection: bar.direction }, !measured && styles.hidden]}
    >
      {bar.buttons.map((b) => (
        <View key={b.key} style={row ? styles.half : undefined}>
          {b.node}
        </View>
      ))}
      {buttons.length === 2 && (
        <View style={styles.measure} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {buttons.map((b) => (
            <View
              key={b.key}
              testID={`button-bar-measure-${b.key}`}
              style={styles.natural}
              onLayout={(e) => {
                const w = widthOf(e);
                setNatural((n) => (n[b.key] === w ? n : { ...n, [b.key]: w }));
              }}
            >
              {b.node}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { gap: GAP },
  half: { flex: 1 },
  hidden: { opacity: 0 },
  measure: { position: 'absolute', top: 0, left: 0, flexDirection: 'row', opacity: 0 },
  natural: { alignSelf: 'flex-start' },
});
