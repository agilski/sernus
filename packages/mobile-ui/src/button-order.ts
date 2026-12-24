/**
 * The one button order across the apps (design.md → Button order, 19 Dec 2026):
 * - side by side: the main action on the right, the other on the left;
 * - stacked: the main action on top, then the others, red outline actions last;
 * - side by side only for a pair whose labels both fit in half the width; three always stack.
 * A filled red button in a confirm ("Cancel and report", "Log out") is that confirm's `main`.
 */

export type ButtonRole = 'main' | 'other' | 'danger';

export interface BarButton<Node> {
  key: string;
  /** `danger` is a red outline action; a filled red confirm is `main`. */
  role: ButtonRole;
  node: Node;
}

export interface BarMeasures {
  /** The bar's width, or null before it is laid out. */
  width: number | null;
  gap: number;
  /** Each button's own width (its label and padding), by key. */
  natural: Partial<Record<string, number>>;
}

export interface ArrangedBar<Node> {
  direction: 'row' | 'column';
  buttons: BarButton<Node>[];
}

const stackRank: Record<ButtonRole, number> = { main: 0, other: 1, danger: 2 };
const rowRank: Record<ButtonRole, number> = { danger: 0, other: 0, main: 1 };

export function arrangeButtons<Node>(buttons: BarButton<Node>[], { width, gap, natural }: BarMeasures): ArrangedBar<Node> {
  const half = width === null ? 0 : (width - gap) / 2;
  const fits = buttons.length === 2 && width !== null && buttons.every((b) => (natural[b.key] ?? Infinity) <= half);
  const rank = fits ? rowRank : stackRank;
  // Array.prototype.sort is stable, so buttons of the same role keep the order they were given.
  return { direction: fits ? 'row' : 'column', buttons: [...buttons].sort((a, b) => rank[a.role] - rank[b.role]) };
}
