import { colors } from '@sernus/ui-tokens';
import type { ReactNode } from 'react';
import { Circle, G, Path, Rect, Svg } from 'react-native-svg';

/** The categories Home draws a tile icon for (other categories get `other`), and the How it works steps. */
export type DuoIconName = 'ac' | 'stove' | 'massage' | 'event_organizer' | 'other' | 'find' | 'book' | 'track' | 'pay' | 'rate' | 'calendar' | 'pin' | 'toolbox';

interface Shape {
  /** Where the drawing sits in the Figma frame (the blob and glyph keep the frame's coordinates). */
  viewBox: string;
  blob: string;
  /** The glyph's offset fill (Iris) and its outline (Ink), each a translate and scale of a 24-unit drawing. */
  fillAt: [number, number];
  lineAt: [number, number];
  scale: number;
  fill: ReactNode;
  line: ReactNode;
}

const AC_BLOB = 'M76.0 278.3Q73.7 286.4 70.5 293.7Q67.2 301.0 59.2 299.8Q51.3 298.6 43.4 295.3Q35.4 292.0 38.1 283.8Q40.7 275.7 43.8 268.5Q47.0 261.4 54.9 262.2Q62.8 263.0 70.5 266.6Q78.2 270.2 76.0 278.3Z';
const tile = (x: number, blob: string, fill: ReactNode, line: ReactNode): Shape => ({ viewBox: `${x - 24} 257 48 48`, blob, fillAt: [x - 10.56, 270.44], lineAt: [x - 13.2, 267.8], scale: 1.1, fill, line });
const step = (n: number, blob: string, fill: ReactNode, line: ReactNode): Shape => {
  const x = 280 * n;
  return { viewBox: `${32 + x} 186 36 36`, blob, fillAt: [41.04 + x, 195.04], lineAt: [39 + x, 193], scale: 0.916667, fill, line };
};

/** Booking details card blocks (C03 Booking Detail / 2 Booked): the glyph's fill sits 1.8 under its outline. */
const block = (top: number, blob: string, fill: ReactNode, line: ReactNode): Shape => ({ viewBox: `34 ${top} 36 36`, blob, fillAt: [42.8, top + 8.8], lineAt: [41, top + 7], scale: 0.916667, fill, line });

/** Drawings from the C01 Home frame: category tiles and How it works steps. */
const SHAPES: Record<DuoIconName, Shape> = {
  ac: tile(57, AC_BLOB, <Rect x={3} y={4} width={18} height={8} rx={2} />, <><Rect x={3} y={4} width={18} height={8} rx={2} /><Path d="M7 8h6M6 16l-1 3M12 16v3M18 16l1 3" /></>),
  stove: tile(
    149,
    'M165.7 290.3Q159.1 295.4 152.1 299.3Q145.1 303.1 139.5 297.3Q133.9 291.6 129.5 284.2Q125.2 276.8 132.2 271.9Q139.2 266.9 146.0 263.1Q152.8 259.3 158.7 264.7Q164.5 270.1 168.4 277.6Q172.4 285.1 165.7 290.3Z',
    <><Path d="M3 11h18v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /><Path d="M12 3c1.6 1.8 2.5 3 2.5 4.3a2.5 2.5 0 0 1-5 0C9.5 6 10.4 4.8 12 3z" /></>,
    <><Path d="M3 11h18v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /><Path d="M6 11V9.5M18 11V9.5M7 15.5h.01M17 15.5h.01M10 15.5h4" /><Path d="M12 3c1.6 1.8 2.5 3 2.5 4.3a2.5 2.5 0 0 1-5 0C9.5 6 10.4 4.8 12 3z" /></>,
  ),
  massage: tile(
    241,
    'M248.8 298.5Q240.4 298.6 232.5 297.4Q224.6 296.3 223.6 288.3Q222.5 280.4 223.5 271.8Q224.5 263.3 233.0 263.6Q241.6 263.9 249.3 264.9Q257.1 266.0 258.5 273.8Q259.9 281.7 258.6 290.0Q257.2 298.4 248.8 298.5Z',
    <><Circle cx={5.5} cy={10.5} r={2} /><Path d="M8.5 12.5h10.5a2 2 0 0 1 2 2V16H8.5z" /></>,
    <><Circle cx={5.5} cy={10.5} r={2} /><Path d="M8.5 12.5h10.5a2 2 0 0 1 2 2V16H8.5z" /><Path d="M2.5 16h19M4.5 16v3.5M19.5 16v3.5" /><Path d="M10.5 8.5c.7-1.5 2.3-1.5 3 0M15 8.5c.7-1.5 2.3-1.5 3 0" /></>,
  ),
  event_organizer: tile(
    333,
    'M328.7 299.7Q321.9 294.7 316.3 289.0Q310.7 283.3 314.7 276.4Q318.6 269.4 324.6 263.2Q330.5 256.9 337.1 262.3Q343.8 267.7 349.3 273.2Q354.9 278.7 351.3 285.8Q347.7 292.9 341.6 298.8Q335.5 304.6 328.7 299.7Z',
    <Path d="M4 20l4.5-11 6.5 6.5z" />,
    <><Path d="M4 20l4.5-11 6.5 6.5z" /><Path d="M7 14.5l2.5 2.5M13.5 3.5v2.5M18 6l1.6-1.6M20.5 10.5H18M14.5 9.5c1.4-1.4 3.4-1.6 4.6-.6" /></>,
  ),
  // Components / Icons – Categories, "icon-other" (any other category): a concierge bell on its own blob,
  // drawn at scale 1, so the view box is sized to give the glyph the same share of the tile as the 1.1× tiles.
  other: {
    viewBox: '134.2 538.2 43.6 43.6',
    blob: 'M171 560Q171.3 574.7 156 574.25Q140.25 573.8 141.6 560Q142.5 544.4 156 545Q170.1 545.3 171 560Z',
    fillAt: [145.6, 549.6],
    lineAt: [144, 548],
    scale: 1,
    fill: <Path d="M5 17a7 7 0 0 1 14 0z" />,
    line: <Path d="M4 17a8 8 0 0 1 16 0M3 20h18M12 9V6M10 6h4" />,
  },
  find: step(
    0,
    'M38.7 213.5Q36.8 207.3 36.0 201.2Q35.1 195.1 40.8 192.6Q46.5 190.1 53.1 189.1Q59.6 188.0 61.2 194.4Q62.9 200.8 63.7 206.8Q64.6 212.8 59.1 215.5Q53.5 218.2 47.0 219.0Q40.5 219.7 38.7 213.5Z',
    <Circle cx={10.5} cy={10.5} r={6.5} />,
    <><Circle cx={10.5} cy={10.5} r={6.5} /><Path d="M15.5 15.5L20.5 20.5" /></>,
  ),
  book: step(
    1,
    'M344.0 208.8Q339.6 213.6 334.8 217.5Q330.0 221.3 325.0 217.7Q319.9 214.1 315.6 209.0Q311.3 204.0 316.0 199.3Q320.6 194.6 325.3 190.8Q330.0 187.0 335.2 190.3Q340.3 193.7 344.3 198.8Q348.4 204.0 344.0 208.8Z',
    <Rect x={4} y={5} width={17} height={16} rx={3} />,
    <><Rect x={3.5} y={5} width={17} height={15.5} rx={3} /><Path d="M8 3v4M16 3v4" /><Path d="M8.5 13.5l2.5 2.5 4.5-5" /></>,
  ),
  track: step(
    2,
    'M595.2 204.8Q597.5 198.7 600.5 193.3Q603.5 187.9 609.5 189.4Q615.6 190.9 621.5 193.9Q627.3 197.0 624.8 203.1Q622.2 209.2 619.3 214.5Q616.4 219.8 610.3 218.6Q604.3 217.5 598.6 214.2Q593.0 210.9 595.2 204.8Z',
    <Path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z" />,
    <><Path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z" /><Circle cx={12} cy={9.5} r={2.5} /></>,
  ),
  pay: step(
    3,
    'M889.2 218.8Q883.4 215.9 878.4 212.3Q873.3 208.8 875.4 202.9Q877.5 197.1 881.2 191.6Q884.8 186.0 890.6 189.2Q896.4 192.4 901.4 195.9Q906.3 199.3 904.6 205.2Q902.8 211.1 898.9 216.4Q895.1 221.6 889.2 218.8Z',
    <Rect x={3} y={6} width={18} height={13} rx={3} />,
    <><Rect x={3} y={6} width={18} height={13} rx={3} /><Path d="M3 10h18" /><Rect x={14.5} y={12.5} width={6.5} height={3.5} rx={1.75} /></>,
  ),
  rate: step(
    4,
    'M1162.8 191.1Q1169.3 190.4 1175.4 190.8Q1181.6 191.1 1182.9 197.2Q1184.3 203.3 1184.1 209.9Q1183.9 216.5 1177.3 216.9Q1170.7 217.2 1164.7 216.9Q1158.6 216.6 1157.0 210.7Q1155.4 204.8 1155.9 198.2Q1156.4 191.7 1162.8 191.1Z',
    <Path d="M12 3.5l2.6 5.4 5.9.7-4.4 4 1.2 5.9-5.3-3-5.3 3 1.2-5.9-4.4-4 5.9-.7z" />,
    <Path d="M12 3.5l2.6 5.4 5.9.7-4.4 4 1.2 5.9-5.3-3-5.3 3 1.2-5.9-4.4-4 5.9-.7z" />,
  ),
  calendar: block(
    342,
    'M64.3 364.2Q60.5 368.5 56.2 371.9Q52.0 375.3 47.5 372.1Q43.1 368.9 39.3 364.5Q35.5 360.0 39.6 355.9Q43.7 351.7 47.9 348.4Q52.0 345.0 56.6 347.9Q61.1 350.9 64.7 355.4Q68.2 360.0 64.3 364.2Z',
    <Rect x={3.5} y={5} width={17} height={15.5} rx={3} />,
    <><Rect x={3.5} y={5} width={17} height={15.5} rx={3} /><Path d="M8 3v4M16 3v4" /><Path d="M8.5 13.5l2.5 2.5 4.5-5" /></>,
  ),
  pin: block(
    396,
    'M39.0 414.7Q41.0 409.3 43.6 404.6Q46.3 399.8 51.6 401.1Q56.9 402.4 62.1 405.1Q67.3 407.8 65.0 413.2Q62.8 418.6 60.2 423.2Q57.6 427.9 52.3 426.9Q47.0 425.9 42.0 423.0Q37.0 420.1 39.0 414.7Z',
    <Path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z" />,
    <><Path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z" /><Circle cx={12} cy={9.5} r={2.5} /></>,
  ),
  toolbox: block(
    450,
    'M43.6 478.0Q41.0 472.9 39.4 467.7Q37.7 462.5 42.3 459.5Q46.9 456.5 52.4 454.5Q57.9 452.6 60.3 457.9Q62.7 463.2 64.3 468.3Q66.0 473.4 61.6 476.6Q57.2 479.8 51.7 481.5Q46.2 483.1 43.6 478.0Z',
    <Rect x={3} y={8} width={18} height={12} rx={3} />,
    <><Rect x={3} y={8} width={18} height={12} rx={3} /><Path d="M9 8V6.5A2.5 2.5 0 0 1 11.5 4h1A2.5 2.5 0 0 1 15 6.5V8" /><Path d="M3 13.5h18" /></>,
  ),
};

/** A two-tone drawing on a Pale Eggshell blob: an Iris fill offset under an Ink outline (Figma "duo" icons). */
export function DuoIcon({ name, size }: { name: DuoIconName; size: number }) {
  const s = SHAPES[name];
  return (
    <Svg width={size} height={size} viewBox={s.viewBox} accessible={false}>
      <Path d={s.blob} fill={colors.brand.primaryLight} />
      <G transform={`translate(${s.fillAt[0]},${s.fillAt[1]}) scale(${s.scale})`} fill={colors.brand.primaryMid} stroke="none">
        {s.fill}
      </G>
      <G transform={`translate(${s.lineAt[0]},${s.lineAt[1]}) scale(${s.scale})`} fill="none" stroke={colors.neutral.ink} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
        {s.line}
      </G>
    </Svg>
  );
}

/** A category's tile drawing by its slug. */
export const categoryIcon = (slug: string): DuoIconName => (slug === 'ac' || slug === 'stove' || slug === 'massage' || slug === 'event_organizer' ? slug : 'other');
