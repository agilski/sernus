import { colors } from '@sernus/ui-tokens';
import type { ReactNode } from 'react';
import { Circle, G, Path, Svg } from 'react-native-svg';

export type LineIconName = 'pin' | 'chevronDown' | 'search' | 'filter' | 'clock' | 'close' | 'back' | 'plus' | 'heart' | 'star';

/** Line drawings from the C02 frames, on a 24-unit grid. */
const SHAPES: Record<LineIconName, ReactNode> = {
  pin: (
    <>
      <Path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z" />
      <Circle cx={12} cy={10} r={2.5} />
    </>
  ),
  chevronDown: <Path d="M6 9l6 6 6-6" />,
  search: (
    <>
      <Circle cx={11} cy={11} r={7} />
      <Path d="M16.5 16.5L21 21" />
    </>
  ),
  filter: (
    <>
      <Path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <Circle cx={15} cy={7} r={2} />
      <Circle cx={9} cy={17} r={2} />
    </>
  ),
  clock: (
    <>
      <Circle cx={12} cy={12} r={9} />
      <Path d="M12 7v5l3 2" />
    </>
  ),
  close: <Path d="M6 6l12 12M18 6L6 18" />,
  back: <Path d="M15 5l-7 7 7 7" />,
  plus: <Path d="M12 5v14M5 12h14" />,
  heart: <Path d="M12 20s-8-5.2-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 14.8 12 20 12 20z" />,
  star: <Path d="M12 2l3 6.5 7 .9-5.2 4.9 1.4 7L12 17.8 5.8 21.3l1.4-7L2 9.4l7-.9z" />,
};

export interface LineIconProps {
  name: LineIconName;
  size?: number;
  color?: string;
  /** Filled shapes: the saved heart, rating stars. */
  fill?: string;
  strokeWidth?: number;
}

/** A small line icon; decorative, so screen readers skip it (the control around it has the label). */
export function LineIcon({ name, size = 20, color = colors.neutral.ink, fill = 'none', strokeWidth = 2 }: LineIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <G fill={fill} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        {SHAPES[name]}
      </G>
    </Svg>
  );
}
