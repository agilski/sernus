import { render, screen } from '@testing-library/react-native';

import { NotificationIcon } from './notification-icon';

type Node = { props: Record<string, unknown>; children?: (Node | string)[] | null };
const all = (node: Node | Node[] | null, found: Node[] = []): Node[] => {
  if (!node) return found;
  for (const n of Array.isArray(node) ? node : [node]) {
    found.push(n);
    for (const c of n.children ?? []) if (typeof c !== 'string') all(c, found);
  }
  return found;
};
const drawn = () => all(screen.toJSON() as Node).map((n) => n.props.d).filter((d): d is string => typeof d === 'string');

const FLAG = 'M6.5 4.5h11l-2.6 4.2 2.6 4.3h-11z';
const DOCUMENT = 'M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z';

describe('NotificationIcon', () => {
  it.each(['info', 'action', 'done'] as const)('draws report lines with the flag (icon-report), %s tone', async (tone) => {
    await render(<NotificationIcon category="report" tone={tone} />);
    expect(drawn()).toContain(FLAG);
    expect(drawn()).not.toContain(DOCUMENT);
  });

  it('keeps the document for quote lines', async () => {
    await render(<NotificationIcon category="quote" tone="info" />);
    expect(drawn()).toContain(DOCUMENT);
    expect(drawn()).not.toContain(FLAG);
  });
});
