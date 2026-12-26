import { colors } from '@sernus/ui-tokens';
import type { ReactNode } from 'react';
import { Circle, G, Path, Svg } from 'react-native-svg';

export type MenuIconName = 'account' | 'address' | 'heart' | 'settings' | 'logOut' | 'delete';

/** The blob behind every menu icon (Components → Icons / Menu and tabs), drawn for a 38 × 36 box. */
const BLOB = 'M58.0 200.8Q53.6 205.6 48.8 209.5Q44.0 213.3 39.0 209.7Q33.9 206.1 29.6 201.0Q25.3 196.0 30.0 191.3Q34.6 186.6 39.3 182.8Q44.0 179.0 49.2 182.3Q54.3 185.7 58.3 190.8Q62.4 196.0 58.0 200.8Z';

/** Each icon's filled shape (the offset print) and its line drawing, on a 24-unit grid. */
const SHAPES: Record<MenuIconName, { fill: ReactNode; line: ReactNode }> = {
  account: {
    fill: (
      <>
        <Circle cx={12} cy={8} r={4} />
        <Path d="M4.5 20.5a7.5 7.5 0 0 1 15 0z" />
      </>
    ),
    line: (
      <>
        <Circle cx={12} cy={8} r={4} />
        <Path d="M4.5 20.5a7.5 7.5 0 0 1 15 0z" />
      </>
    ),
  },
  address: {
    fill: <Path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z" />,
    line: (
      <>
        <Path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z" />
        <Circle cx={12} cy={9.5} r={2.5} />
      </>
    ),
  },
  heart: {
    fill: <Path d="M12 20s-8-5.2-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 14.8 12 20 12 20z" />,
    line: <Path d="M12 20s-8-5.2-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 14.8 12 20 12 20z" />,
  },
  settings: {
    fill: <Path d="M12 3.5l1.6 2 2.5-.6.8 2.4 2.4.8-.6 2.5 2 1.4-2 1.4.6 2.5-2.4.8-.8 2.4-2.5-.6L12 20.5l-1.6-2-2.5.6-.8-2.4-2.4-.8.6-2.5-2-1.4 2-1.4-.6-2.5 2.4-.8.8-2.4 2.5.6z" />,
    line: (
      <>
        <Path d="M12 3.5l1.6 2 2.5-.6.8 2.4 2.4.8-.6 2.5 2 1.4-2 1.4.6 2.5-2.4.8-.8 2.4-2.5-.6L12 20.5l-1.6-2-2.5.6-.8-2.4-2.4-.8.6-2.5-2-1.4 2-1.4-.6-2.5 2.4-.8.8-2.4 2.5.6z" />
        <Circle cx={12} cy={12} r={3} />
      </>
    ),
  },
  logOut: {
    fill: <Path d="M13 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H13z" />,
    line: (
      <>
        <Path d="M13 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H13z" />
        <Path d="M10.5 12H20M16.5 8.5L20 12l-3.5 3.5" />
      </>
    ),
  },
  delete: {
    fill: <Path d="M6.5 7l1 13h9l1-13z" />,
    line: (
      <>
        <Path d="M6.5 7l1 13h9l1-13z" />
        <Path d="M4 7h16M9.5 7V4.5h5V7M10 11v5.5M14 11v5.5" />
      </>
    ),
  },
};

/** A Profile menu icon in the Sernus style: a tinted blob, the shape's fill shifted down-right, one dark line (red for Delete). */
export function MenuIcon({ name }: { name: MenuIconName }) {
  const danger = name === 'delete';
  const { fill, line } = SHAPES[name];
  return (
    <Svg width={38} height={36} viewBox="25 178 38 36" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={BLOB} fill={danger ? colors.red.bg : colors.brand.primaryLight} />
      <G transform="translate(35.5,187.5) scale(0.8333)" fill={danger ? colors.red.mid : colors.brand.primaryMid}>
        {fill}
      </G>
      <G
        transform="translate(34,186) scale(0.8333)"
        fill="none"
        stroke={danger ? colors.action.delete : colors.neutral.ink}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {line}
      </G>
    </Svg>
  );
}
