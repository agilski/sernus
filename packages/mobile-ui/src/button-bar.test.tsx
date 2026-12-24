import { fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, StyleSheet, Text } from 'react-native';

import { ButtonBar } from './button-bar.js';

const button = (label: string) => (
  <Pressable accessibilityRole="button">
    <Text>{label}</Text>
  </Pressable>
);

const layout = (width: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height: 48 } } });

async function renderBar(widths: { bar: number; decline: number; confirm: number }) {
  await render(
    <ButtonBar
      buttons={[
        { key: 'confirm', role: 'main', node: button('Confirm booking') },
        { key: 'decline', role: 'other', node: button('Decline') },
      ]}
    />,
  );
  // Hidden (see-through) until measured, so the first lookups include hidden elements.
  const hidden = { includeHiddenElements: true };
  await fireEvent(screen.getByTestId('button-bar', hidden), 'layout', layout(widths.bar));
  await fireEvent(screen.getByTestId('button-bar-measure-decline', hidden), 'layout', layout(widths.decline));
  await fireEvent(screen.getByTestId('button-bar-measure-confirm', hidden), 'layout', layout(widths.confirm));
}

describe('ButtonBar', () => {
  it('sits side by side with the main action on the right when both labels fit', async () => {
    await renderBar({ bar: 328, decline: 90, confirm: 150 });

    expect(screen.getByTestId('button-bar').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ flexDirection: 'row' })]));
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.getAllByText(/Decline|Confirm booking/).map((t) => t.props.children)).toEqual(['Decline', 'Confirm booking']);
    // Side by side, each takes half the width.
    expect(screen.getAllByRole('button').map((b) => StyleSheet.flatten(b.parent?.props.style)?.flex)).toEqual([1, 1]);
  });

  it('stacks with the main action on top when a label is too long', async () => {
    await renderBar({ bar: 328, decline: 90, confirm: 200 });

    expect(screen.getByTestId('button-bar').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ flexDirection: 'column' })]));
    expect(screen.getAllByText(/Decline|Confirm booking/).map((t) => t.props.children)).toEqual(['Confirm booking', 'Decline']);
  });

  it('stays hidden until both buttons are measured, so it never jumps from a stack to a row', async () => {
    await render(
      <ButtonBar
        buttons={[
          { key: 'confirm', role: 'main', node: button('Confirm booking') },
          { key: 'decline', role: 'other', node: button('Decline') },
        ]}
      />,
    );

    const bar = screen.getByTestId('button-bar', { includeHiddenElements: true });
    expect(bar).not.toBeVisible();
    expect(StyleSheet.flatten(bar.props.style).opacity).toBe(0);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('shows itself once measured', async () => {
    await renderBar({ bar: 328, decline: 90, confirm: 150 });

    expect(screen.getByTestId('button-bar')).toBeVisible();
  });

  it('shows three buttons straight away, stacked, as nothing needs measuring', async () => {
    await render(
      <ButtonBar
        buttons={[
          { key: 'report', role: 'danger', node: button('Customer didn’t pay') },
          { key: 'confirm', role: 'main', node: button('Cash received') },
          { key: 'chat', role: 'other', node: button('Chat customer') },
        ]}
      />,
    );

    expect(screen.getAllByText(/Customer didn’t pay|Cash received|Chat customer/).map((t) => t.props.children)).toEqual([
      'Cash received',
      'Chat customer',
      'Customer didn’t pay',
    ]);
  });

  it('shows each button once to screen readers (the measuring copy is hidden)', async () => {
    await renderBar({ bar: 328, decline: 90, confirm: 150 });

    expect(screen.getAllByRole('button')).toHaveLength(2);
  });
});
