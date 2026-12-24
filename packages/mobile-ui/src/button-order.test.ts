import { arrangeButtons, type BarButton } from './button-order.js';

const main: BarButton<string> = { key: 'confirm', role: 'main', node: 'Confirm booking' };
const other: BarButton<string> = { key: 'decline', role: 'other', node: 'Decline' };
const danger: BarButton<string> = { key: 'report', role: 'danger', node: 'Customer didn’t pay' };
const keys = (buttons: BarButton<string>[]) => buttons.map((b) => b.key);

// design.md → Button order (19 Dec 2026)
describe('arrangeButtons', () => {
  it('puts a pair side by side, the main action on the right, when both fit in half the width', () => {
    const bar = arrangeButtons([main, other], { width: 328, gap: 12, natural: { confirm: 150, decline: 90 } });

    expect(bar.direction).toBe('row');
    expect(keys(bar.buttons)).toEqual(['decline', 'confirm']);
  });

  it('stacks a pair when one label is too long for half the width, the main action on top', () => {
    const bar = arrangeButtons([other, main], { width: 328, gap: 12, natural: { confirm: 159, decline: 90 } });

    expect(bar.direction).toBe('column');
    expect(keys(bar.buttons)).toEqual(['confirm', 'decline']);
  });

  it('counts a label exactly half the width (less the gap) as fitting', () => {
    expect(arrangeButtons([main, other], { width: 328, gap: 12, natural: { confirm: 158, decline: 158 } }).direction).toBe('row');
  });

  it('always stacks three buttons: main on top, red outline actions last', () => {
    const bar = arrangeButtons([danger, main, other], { width: 1000, gap: 12, natural: { confirm: 10, decline: 10, report: 10 } });

    expect(bar.direction).toBe('column');
    expect(keys(bar.buttons)).toEqual(['confirm', 'decline', 'report']);
  });

  it('stacks a red outline action under the main one', () => {
    const bar = arrangeButtons([danger, other], { width: 200, gap: 12, natural: { decline: 150, report: 150 } });

    expect(keys(bar.buttons)).toEqual(['decline', 'report']);
  });

  it('stacks until the widths are known (nothing measured yet)', () => {
    expect(arrangeButtons([main, other], { width: null, gap: 12, natural: {} }).direction).toBe('column');
    expect(arrangeButtons([main, other], { width: 328, gap: 12, natural: { confirm: 100 } }).direction).toBe('column');
  });

  it('keeps one button as it is', () => {
    const bar = arrangeButtons([main], { width: 328, gap: 12, natural: { confirm: 100 } });

    expect(bar.direction).toBe('column');
    expect(keys(bar.buttons)).toEqual(['confirm']);
  });
});
