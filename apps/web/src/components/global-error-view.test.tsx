import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GlobalErrorView } from './global-error-view';

const captureException = vi.hoisted(() => vi.fn());
vi.mock('@sentry/nextjs', () => ({ captureException }));
vi.mock('next/navigation', () => ({ usePathname: () => '/en/providers' }));

afterEach(() => captureException.mockClear());

describe('GlobalErrorView', () => {
  it('reports the error to Sentry once', () => {
    const error = new Error('boom');

    render(<GlobalErrorView error={error} reset={() => {}} />);

    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(error);
  });

  it('says what happened in the page’s language and lets the person try again', () => {
    const reset = vi.fn();

    render(<GlobalErrorView error={new Error('boom')} reset={reset} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeTruthy();
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
