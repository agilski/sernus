import type { NotificationCategory, NotificationTone } from '@sernus/contracts';
import { colors } from '@sernus/ui-tokens';
import type { ReactNode } from 'react';
import { Circle, G, Path, Rect, Svg } from 'react-native-svg';

type Shape = NotificationCategory;

/**
 * design.md → Notification icons, from Components / Notification Icons – Reference: a soft blob in
 * the tone's tint, the icon's shape filled with the tone's mid colour shifted down-right, and one ink
 * line on top. Each shape keeps its blob and its centre on the reference page (x 640).
 */
const SHAPES: Record<Shape, { cy: number; blob: string; fill: (color: string) => ReactNode; line: ReactNode }> = {
  booking: {
    cy: 236,
    blob: 'M663.9 244.2Q656.4 252.4 648.2 259.0Q640.0 265.6 631.4 259.4Q622.8 253.2 615.4 244.6Q608.1 236.0 616.1 228.0Q624.0 220.0 632.0 213.5Q640.0 207.0 648.8 212.7Q657.6 218.4 664.5 227.2Q671.3 236.0 663.9 244.2Z',
    fill: (c) => <Rect x={3.5} y={5} width={17} height={15.5} rx={3} fill={c} />,
    line: (
      <>
        <Rect x={3.5} y={5} width={17} height={15.5} rx={3} />
        <Path d="M8 3v4M16 3v4" />
        <Path d="M8.5 13.5l2.5 2.5 4.5-5" />
      </>
    ),
  },
  quote: {
    cy: 340,
    blob: 'M654.1 360.9Q643.2 363.0 632.7 363.3Q622.2 363.6 619.0 353.5Q615.9 343.4 615.2 332.1Q614.5 320.8 625.7 319.2Q636.9 317.6 647.2 317.2Q657.5 316.8 661.1 326.7Q664.7 336.5 664.9 347.7Q665.0 358.8 654.1 360.9Z',
    fill: (c) => <Path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill={c} />,
    line: (
      <>
        <Path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
        <Path d="M14 3v5h5" />
        <Path d="M8.5 13h7M8.5 16.5h4.5" />
      </>
    ),
  },
  payment: {
    cy: 444,
    blob: 'M638.7 469.2Q628.8 464.3 620.2 458.2Q611.6 452.2 615.1 442.2Q618.7 432.2 625.0 422.8Q631.2 413.3 641.1 418.8Q651.0 424.2 659.4 430.1Q667.9 436.0 664.8 446.0Q661.8 456.1 655.2 465.1Q648.6 474.1 638.7 469.2Z',
    fill: (c) => <Rect x={3} y={6} width={18} height={13} rx={3} fill={c} />,
    line: (
      <>
        <Rect x={3} y={6} width={18} height={13} rx={3} />
        <Path d="M3 10h18" />
        <Rect x={14.5} y={12.5} width={6.5} height={3.5} rx={1.75} />
      </>
    ),
  },
  job: {
    cy: 548,
    blob: 'M623.8 567.3Q618.8 557.4 615.6 547.4Q612.4 537.4 621.2 531.6Q630.1 525.7 640.8 522.0Q651.4 518.2 656.0 528.5Q660.7 538.8 663.9 548.6Q667.1 558.4 658.6 564.6Q650.1 570.8 639.5 574.0Q628.8 577.2 623.8 567.3Z',
    fill: (c) => <Rect x={3} y={8} width={18} height={12} rx={3} fill={c} />,
    line: (
      <>
        <Rect x={3} y={8} width={18} height={12} rx={3} />
        <Path d="M9 8V6.5A2.5 2.5 0 0 1 11.5 4h1A2.5 2.5 0 0 1 15 6.5V8" />
        <Path d="M3 13.5h18" />
      </>
    ),
  },
  photos: {
    cy: 652,
    blob: 'M615.4 657.7Q617.4 646.8 620.9 636.8Q624.3 626.9 634.9 627.6Q645.5 628.3 656.3 631.7Q667.1 635.1 664.5 646.1Q662.0 657.1 658.7 666.8Q655.4 676.6 644.9 676.4Q634.4 676.3 623.9 672.4Q613.4 668.6 615.4 657.7Z',
    fill: (c) => <Rect x={3} y={7} width={18} height={13} rx={3} fill={c} />,
    line: (
      <>
        <Rect x={3} y={7} width={18} height={13} rx={3} />
        <Path d="M8 7l1.6-2.5h4.8L16 7" />
        <Circle cx={12} cy={13.5} r={3.4} />
      </>
    ),
  },
  chat: {
    cy: 756,
    blob: 'M616.9 745.7Q625.1 738.2 633.8 732.4Q642.6 726.5 650.6 733.4Q658.7 740.3 665.2 749.6Q671.8 758.8 663.2 766.1Q654.5 773.3 646.0 779.1Q637.5 784.9 629.2 778.5Q620.9 772.0 614.8 762.7Q608.8 753.3 616.9 745.7Z',
    fill: (c) => <Path d="M6 4.5h12A2.5 2.5 0 0 1 20.5 7v7.5A2.5 2.5 0 0 1 18 17h-6.5l-4.5 3.5V17H6a2.5 2.5 0 0 1-2.5-2.5V7A2.5 2.5 0 0 1 6 4.5z" fill={c} />,
    line: (
      <>
        <Path d="M6 4.5h12A2.5 2.5 0 0 1 20.5 7v7.5A2.5 2.5 0 0 1 18 17h-6.5l-4.5 3.5V17H6a2.5 2.5 0 0 1-2.5-2.5V7A2.5 2.5 0 0 1 6 4.5z" />
        <Path d="M8 10.5h.01M12 10.5h.01M16 10.5h.01" />
      </>
    ),
  },
  review: {
    cy: 860,
    blob: 'M627.8 837.9Q638.8 836.8 649.3 837.4Q659.8 838.0 662.1 848.4Q664.3 858.7 664.0 870.0Q663.7 881.3 652.4 882.0Q641.2 882.6 630.9 882.1Q620.6 881.6 617.8 871.4Q615.1 861.3 615.9 850.2Q616.7 839.0 627.8 837.9Z',
    fill: (c) => <Path d="M12 3.5l2.6 5.4 5.9.7-4.4 4 1.2 5.9-5.3-3-5.3 3 1.2-5.9-4.4-4 5.9-.7z" fill={c} />,
    line: <Path d="M12 3.5l2.6 5.4 5.9.7-4.4 4 1.2 5.9-5.3-3-5.3 3 1.2-5.9-4.4-4 5.9-.7z" />,
  },
  team: {
    cy: 964,
    blob: 'M643.5 939.0Q653.0 944.8 661.0 951.6Q669.0 958.4 664.6 968.0Q660.2 977.6 653.1 986.5Q646.1 995.3 636.7 989.0Q627.4 982.8 619.4 976.1Q611.5 969.5 615.4 959.8Q619.3 950.1 626.7 941.7Q634.0 933.3 643.5 939.0Z',
    fill: (c) => (
      <>
        <Circle cx={9} cy={8.8} r={3.3} fill={c} />
        <Path d="M3 19.5a6 6 0 0 1 12 0" fill={c} />
      </>
    ),
    line: (
      <>
        <Circle cx={9} cy={8.8} r={3.3} />
        <Path d="M3 19.5a6 6 0 0 1 12 0" />
        <Circle cx={16.8} cy={9.6} r={2.6} />
        <Path d="M16 14a4.6 4.6 0 0 1 5 5.5" />
      </>
    ),
  },
  // icon-report (31 Dec 2026): a flag on its pole.
  report: {
    cy: 1068,
    blob: 'M619.1 1053.9Q628.4 1047.9 638.0 1043.7Q647.7 1039.4 654.4 1047.6Q661.1 1055.8 666.0 1066.0Q670.8 1076.3 661.1 1081.9Q651.3 1087.6 641.9 1091.8Q632.5 1096.0 625.4 1088.2Q618.4 1080.5 614.1 1070.2Q609.7 1059.9 619.1 1053.9Z',
    fill: (c) => <Path d="M6.5 4.5h11l-2.6 4.2 2.6 4.3h-11z" fill={c} />,
    line: (
      <>
        <Path d="M6.5 4.5h11l-2.6 4.2 2.6 4.3h-11z" />
        <Path d="M6.5 3.5v17" />
      </>
    ),
  },
};

const CX = 640;
const SCALE = 1.45;

/** A notification's icon: the topic's shape, the tone's blob and fill (C05 list, 50 px). */
export function NotificationIcon({ category, tone, size = 50 }: { category: NotificationCategory; tone: NotificationTone; size?: number }) {
  const shape = SHAPES[category];
  const { bg, fill } = colors.tone[tone];
  const half = 12 * SCALE;
  // The fill sits an eighth of the icon down-right of the line.
  const shift = 2.4 * SCALE;
  return (
    <Svg width={size} height={size} viewBox={`${CX - 32} ${shape.cy - 32} 64 64`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={shape.blob} fill={bg} />
      <G transform={`translate(${CX - half + shift} ${shape.cy - half + shift}) scale(${SCALE})`}>{shape.fill(fill)}</G>
      <G transform={`translate(${CX - half} ${shape.cy - half}) scale(${SCALE})`} fill="none" stroke={colors.neutral.ink} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
        {shape.line}
      </G>
    </Svg>
  );
}
