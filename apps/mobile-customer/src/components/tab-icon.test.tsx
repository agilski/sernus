import { colors } from '@sernus/ui-tokens';
import { render, screen } from '@testing-library/react-native';

import { TabIcon, tabBarIconFor, type TabIconName } from './tab-icon';

type Node = { props: Record<string, unknown>; children?: (Node | string)[] | null };
const all = (node: Node | Node[] | null, found: Node[] = []): Node[] => {
  if (!node) return found;
  for (const n of Array.isArray(node) ? node : [node]) {
    found.push(n);
    for (const c of n.children ?? []) if (typeof c !== 'string') all(c, found);
  }
  return found;
};
/** react-native-svg packs a colour as opaque ARGB. */
const argb = (hex: string) => (0xff000000 + parseInt(hex.slice(1), 16)) >>> 0;
const paints = (key: 'fill' | 'stroke') =>
  all(screen.toJSON() as Node)
    .map((n) => (n.props[key] as { payload?: number } | undefined)?.payload)
    .filter((p): p is number => typeof p === 'number');

const names: TabIconName[] = ['home', 'providers', 'bookings', 'chat'];

describe('TabIcon', () => {
  it.each(names)('%s, active: on the Eggshell blob with the purple fill and a dark line', async (name) => {
    await render(<TabIcon name={name} focused />);
    expect(paints('fill')).toEqual(expect.arrayContaining([argb(colors.brand.primaryLight), argb(colors.brand.primaryMid)]));
    expect(paints('stroke')).toContain(argb(colors.neutral.ink));
  });

  it.each(names)('%s, inactive: a plain grey line, no blob or fill', async (name) => {
    await render(<TabIcon name={name} focused={false} />);
    expect(paints('fill')).not.toContain(argb(colors.brand.primaryLight));
    expect(paints('fill')).not.toContain(argb(colors.brand.primaryMid));
    expect(paints('stroke')).toContain(argb(colors.grey.icon));
  });

  it('is hidden from screen readers (the tab label names it)', async () => {
    await render(<TabIcon name="home" focused />);
    expect(screen.queryByTestId('tab-icon-home')).toBeNull();
    expect(screen.getByTestId('tab-icon-home', { includeHiddenElements: true })).toBeTruthy();
  });
});

describe('tabBarIconFor', () => {
  it('gives the tab bar an icon that follows the focused state', async () => {
    const Icon = tabBarIconFor('chat');
    await render(<Icon focused />);
    expect(paints('fill')).toContain(argb(colors.brand.primaryLight));
  });
});
