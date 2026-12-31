import { colors } from '@sernus/ui-tokens';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { SernusLogo } from './sernus-logo';

type Node = { props: Record<string, unknown>; children?: (Node | string)[] | null };
const all = (node: Node | Node[] | null, found: Node[] = []): Node[] => {
  if (!node) return found;
  for (const n of Array.isArray(node) ? node : [node]) {
    found.push(n);
    for (const c of n.children ?? []) if (typeof c !== 'string') all(c, found);
  }
  return found;
};
/** The strokes under the mark that keep its two loops apart (10 wide). */
const keylines = () => all(screen.toJSON() as Node).filter((n) => n.props.strokeWidth === 10 || n.props.strokeWidth === '10');
/** react-native-svg packs a colour as opaque ARGB. */
const argb = (hex: string) => (0xff000000 + parseInt(hex.slice(1), 16)) >>> 0;
const strokeOf = (n: Node) => (n.props.stroke as { payload: number }).payload;

describe('SernusLogo', () => {
  it('draws the keyline white by default (the Home header is white)', async () => {
    await render(<SernusLogo />);
    expect(keylines().length).toBeGreaterThan(0);
    for (const k of keylines()) expect(strokeOf(k)).toBe(argb(colors.neutral.white));
  });

  it('draws the keyline in the background colour it sits on, so no halo shows (the account band)', async () => {
    await render(<SernusLogo wordSize={44} keyline={colors.brand.primaryLight} />);
    expect(keylines().length).toBeGreaterThan(0);
    for (const k of keylines()) expect(strokeOf(k)).toBe(argb(colors.brand.primaryLight));
  });

  it('tightens the wordmark in proportion to its size (-0.025em, as in the frames)', async () => {
    await render(<SernusLogo wordSize={44} />);
    const word = screen.getByText(/^ser/);
    expect(StyleSheet.flatten(word.props.style).letterSpacing).toBeCloseTo(-1.1);
  });

  it('centres the resized mark on the lowercase letters, not the text box (0.09 em lower)', async () => {
    await render(<SernusLogo wordSize={44} />);
    const svg = all(screen.toJSON() as Node).find((n) => n.props.testID === 'sernus-mark');
    expect(StyleSheet.flatten(svg?.props.style as object)).toMatchObject({ transform: [{ translateY: expect.closeTo(3.96, 1) }] });
  });
});
