import { colors } from '@sernus/ui-tokens';
import type { ReactNode } from 'react';
import { Circle, G, Path, Rect, Svg } from 'react-native-svg';

export type LineIconName =
  | 'pin'
  | 'chevronDown'
  | 'chevronRight'
  | 'search'
  | 'filter'
  | 'clock'
  | 'close'
  | 'back'
  | 'plus'
  | 'heart'
  | 'star'
  | 'check'
  | 'globe'
  | 'instagram'
  | 'facebook'
  | 'map'
  | 'shield'
  | 'image'
  | 'external'
  | 'bell'
  | 'minus'
  | 'trash'
  | 'chevronLeft'
  | 'camera'
  | 'calendar'
  | 'share'
  | 'chat'
  | 'send'
  | 'upload'
  | 'file'
  | 'wifiOff'
  | 'lock'
  | 'expand'
  | 'locate';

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
  lock: (
    <>
      <Rect x={5} y={11} width={14} height={9} rx={2} />
      <Path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  expand: <Path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />,
  locate: (
    <>
      <Circle cx={12} cy={12} r={7} />
      <Circle cx={12} cy={12} r={2} />
      <Path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </>
  ),
  calendar: (
    <>
      <Rect x={3} y={5} width={18} height={16} rx={3} />
      <Path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  back: <Path d="M15 5l-7 7 7 7" />,
  // C07: the speech bubble (Chats / Empty, the new thread's tip) and the send arrow.
  chat: <Path d="M3 6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H9l-4 4v-4a3 3 0 0 1-2-3z" />,
  send: <Path d="M5 12h14M13 6l6 6-6 6" />,
  upload: <Path d="M12 20V5M6 11l6-6 6 6" />,
  file: <Path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5" />,
  wifiOff: <Path d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 4.2-2.5M12 20h.01M2 8.8a15 15 0 0 1 4.2-2.6M14.8 10.2A10 10 0 0 1 19 12.9M10.7 5.1A15 15 0 0 1 22 8.8" />,
  bell: <Path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" />,
  plus: <Path d="M12 5v14M5 12h14" />,
  heart: <Path d="M12 20s-8-5.2-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 14.8 12 20 12 20z" />,
  star: <Path d="M12 2l3 6.5 7 .9-5.2 4.9 1.4 7L12 17.8 5.8 21.3l1.4-7L2 9.4l7-.9z" />,
  chevronRight: <Path d="M9 6l6 6-6 6" />,
  check: <Path d="M5 12.5l4.5 4.5L19 7.5" />,
  globe: (
    <>
      <Circle cx={12} cy={12} r={9} />
      <Path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
    </>
  ),
  instagram: (
    <>
      <Rect x={3.5} y={3.5} width={17} height={17} rx={5} />
      <Circle cx={12} cy={12} r={4} />
      <Circle cx={17.2} cy={6.8} r={0.6} />
    </>
  ),
  facebook: <Path d="M14 21v-8h2.7l.4-3H14V8.2c0-.9.3-1.5 1.6-1.5h1.6V4.1A21 21 0 0 0 14.9 4C12.6 4 11 5.4 11 8v2H8.5v3H11v8" />,
  map: (
    <>
      <Path d="M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z" />
      <Path d="M9 4v13.5M15 6.5V20" />
    </>
  ),
  shield: <Path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z" />,
  share: (
    <>
      <Path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" />
      <Circle cx={6} cy={12} r={2.5} />
      <Circle cx={18} cy={5.2} r={2.5} />
      <Circle cx={18} cy={18.8} r={2.5} />
    </>
  ),
  image: (
    <>
      <Rect x={3.5} y={4.5} width={17} height={15} rx={2.5} />
      <Circle cx={9} cy={10} r={1.6} />
      <Path d="M20.5 16l-5-5-8.5 8.5" />
    </>
  ),
  external: <Path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  minus: <Path d="M5 12h14" />,
  trash: <Path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />,
  chevronLeft: <Path d="M15 6l-6 6 6 6" />,
  camera: (
    <>
      <Path d="M4 8a2 2 0 0 1 2-2h2l2-2h4l2 2h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
      <Circle cx={12} cy={13} r={3.5} />
    </>
  ),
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
