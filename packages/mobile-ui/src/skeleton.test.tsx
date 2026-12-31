import { messages } from '@sernus/i18n';
import { colors } from '@sernus/ui-tokens';
import { act, render, renderHook, screen } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import { typeScale } from '@sernus/ui-tokens';

import { Skeleton, SkeletonBlock, SkeletonLine, SkeletonText, SKELETON_DELAY_MS, useShowSkeleton } from './skeleton.js';

const styleOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID, { includeHiddenElements: true }).props.style);

describe('useShowSkeleton', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('shows nothing for the first 300 ms, so fast loads don’t flash', async () => {
    const { result } = await renderHook(() => useShowSkeleton(true));
    expect(result.current).toBe(false);
    await act(() => jest.advanceTimersByTime(SKELETON_DELAY_MS - 1));
    expect(result.current).toBe(false);
    await act(() => jest.advanceTimersByTime(1));
    expect(result.current).toBe(true);
  });

  it('stops at once when the load ends, and never starts if it ends early', async () => {
    const { result, rerender } = await renderHook((props: { loading: boolean }) => useShowSkeleton(props.loading), { initialProps: { loading: true } });
    await act(() => jest.advanceTimersByTime(SKELETON_DELAY_MS));
    expect(result.current).toBe(true);
    await rerender({ loading: false });
    expect(result.current).toBe(false);
    await rerender({ loading: true });
    await act(() => jest.advanceTimersByTime(100));
    await rerender({ loading: false });
    await act(() => jest.advanceTimersByTime(SKELETON_DELAY_MS));
    expect(result.current).toBe(false);
  });
});

describe('Skeleton', () => {
  it('is one “Loading” element for screen readers', async () => {
    await render(
      <Skeleton>
        <SkeletonLine size={15} width={120} testID="line" />
      </Skeleton>,
    );
    expect(screen.getByLabelText(messages.en.common.loading)).toBeOnTheScreen();
  });

  it.each([
    [12, 8],
    [13, 8],
    [15, 9],
    [17, 11],
    [22, 14],
  ])('draws a %i px text line as a %i px bar with round ends, in the line grey', async (size, height) => {
    await render(
      <Skeleton>
        <SkeletonLine size={size} width={150} testID="line" />
      </Skeleton>,
    );
    expect(styleOf('line')).toMatchObject({ height, borderRadius: height / 2, width: 150, backgroundColor: colors.neutral.line });
  });

  it('keeps a text bar at 230 px at most', async () => {
    await render(
      <Skeleton>
        <SkeletonLine size={15} width={300} testID="line" />
      </Skeleton>,
    );
    expect(styleOf('line').width).toBe(230);
  });

  it('draws photos, avatars, pills and buttons as blocks of their own shape', async () => {
    await render(
      <Skeleton>
        <SkeletonBlock width={36} height={36} radius={18} testID="avatar" />
      </Skeleton>,
    );
    expect(styleOf('avatar')).toMatchObject({ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.neutral.line });
  });

  it('sweeps a lighter band across every block', async () => {
    await render(
      <Skeleton>
        <SkeletonBlock width={36} height={36} radius={18} />
        <SkeletonLine size={15} width={120} />
      </Skeleton>,
    );
    expect(screen.getAllByTestId('skeleton-shimmer', { includeHiddenElements: true })).toHaveLength(2);
  });

  it('holds still with reduce motion on', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    await render(
      <Skeleton>
        <SkeletonBlock width={36} height={36} radius={18} />
      </Skeleton>,
    );
    expect(screen.queryAllByTestId('skeleton-shimmer', { includeHiddenElements: true })).toHaveLength(0);
  });

  it('takes a text style’s line height, so a skeleton row is as tall as the loaded one', async () => {
    await render(
      <Skeleton>
        <SkeletonText variant="button" width={120} testID="title" />
      </Skeleton>,
    );
    expect(styleOf('title')).toMatchObject({ height: 9, width: 120 });
    const box = screen.getByTestId('title', { includeHiddenElements: true }).parent;
    expect(StyleSheet.flatten(box?.props.style).height).toBe(typeScale.button.lineHeight);
  });
});
