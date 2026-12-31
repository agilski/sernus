import { colors } from '@sernus/ui-tokens';
import type { ReactNode } from 'react';
import { G, Path, Rect, Svg } from 'react-native-svg';

export type TabIconName = 'home' | 'providers' | 'bookings' | 'chat';

/** The blob behind the active tab's icon (R 19, Components → Icons / Menu and tabs), centred on (72, 350). */
const BLOB = 'M87.6 355.4Q82.7 360.7 77.4 365.1Q72.0 369.4 66.4 365.3Q60.7 361.3 55.9 355.6Q51.1 350.0 56.3 344.8Q61.5 339.5 66.8 335.3Q72.0 331.0 77.8 334.7Q83.6 338.4 88.0 344.2Q92.5 350.0 87.6 355.4Z';

/** Each glyph's filled shape (the offset print) and its line drawing, on the 24-unit grid. */
const SHAPES: Record<TabIconName, { fill: ReactNode; line: ReactNode }> = {
  home: {
    fill: <Path d="M5 10.2V20h14v-9.8L12 4z" />,
    line: <Path d="M5 10.2V20h14v-9.8L12 4zM3 11.5l9-8 9 8M10 20v-5h4v5" />,
  },
  providers: {
    fill: <Path d="M4.5 11v9h15v-9" />,
    line: <Path d="M4.5 11v9h15v-9M3 10l2-6h14l2 6M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M10 20v-5h4v5" />,
  },
  bookings: {
    fill: <Rect x={3.5} y={5} width={17} height={15.5} rx={3} />,
    line: (
      <>
        <Rect x={3.5} y={5} width={17} height={15.5} rx={3} />
        <Path d="M3.5 10h17M8 3v4M16 3v4" />
      </>
    ),
  },
  chat: {
    fill: <Path d="M6 4.5h12A2.5 2.5 0 0 1 20.5 7v7.5A2.5 2.5 0 0 1 18 17h-6.5l-4.5 3.5V17H6a2.5 2.5 0 0 1-2.5-2.5V7A2.5 2.5 0 0 1 6 4.5z" />,
    line: <Path d="M6 4.5h12A2.5 2.5 0 0 1 20.5 7v7.5A2.5 2.5 0 0 1 18 17h-6.5l-4.5 3.5V17H6a2.5 2.5 0 0 1-2.5-2.5V7A2.5 2.5 0 0 1 6 4.5z" />,
  },
};

/**
 * A bottom tab icon in the Sernus style (21 Dec 2026): the active tab sits on an Eggshell blob with the
 * purple fill shifted down-right and a dark line; other tabs are a plain grey line. Glyph 24 px.
 */
export function TabIcon({ name, focused }: { name: TabIconName; focused: boolean }) {
  const { fill, line } = SHAPES[name];
  return (
    <Svg testID={`tab-icon-${name}`} width={44} height={42} viewBox="50 329 44 42" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {focused && (
        <>
          <Path d={BLOB} fill={colors.brand.primaryLight} />
          <G transform="translate(61.8,339.8)" fill={colors.brand.primaryMid}>
            {fill}
          </G>
        </>
      )}
      <G transform="translate(60,338)" fill="none" stroke={focused ? colors.neutral.ink : colors.grey.icon} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
        {line}
      </G>
    </Svg>
  );
}

/** The tab bar's `tabBarIcon` option for one tab. */
export const tabBarIconFor = (name: TabIconName) =>
  function TabBarIcon({ focused }: { focused: boolean }) {
    return <TabIcon name={name} focused={focused} />;
  };
