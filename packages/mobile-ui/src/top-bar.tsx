import { colors, spacing } from '@sernus/ui-tokens';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Path, Svg } from 'react-native-svg';

import { Text } from './text.js';

export interface TopBarProps {
  backLabel: string;
  onBack: () => void;
  /** With a title the bar is white with a line under it (Profile); without, it sits on the page (forms). */
  title?: string;
  /** Something at the right end, such as a booking's status badge. */
  trailing?: ReactNode;
}

/** The 56-tall bar at the top of a pushed screen: the Figma back chevron, and an optional title. */
export function TopBar({ backLabel, onBack, title, trailing }: TopBarProps) {
  return (
    <View testID="top-bar" style={[styles.bar, title ? styles.titled : styles.plain]}>
      <Pressable accessibilityRole="button" accessibilityLabel={backLabel} onPress={onBack} hitSlop={spacing[2]} style={styles.back}>
        <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={colors.neutral.ink} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M15 6 L9 12 L15 18" />
        </Svg>
      </Pressable>
      {title ? (
        <Text variant="title" weight="bold" accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing[2], gap: spacing[1] },
  plain: { backgroundColor: 'transparent' },
  titled: { backgroundColor: colors.neutral.white, borderBottomWidth: 1, borderBottomColor: colors.neutral.line },
  trailing: { marginLeft: 'auto', paddingRight: spacing[2] },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
