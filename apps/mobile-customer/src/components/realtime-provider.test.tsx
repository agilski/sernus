import { act, render, screen, waitFor } from '@testing-library/react-native';
import { AppState, Text, type AppStateStatus } from 'react-native';

import { tokens } from '@/utils/session';
import { fakeRealtime } from '@/utils/test-realtime';
import { createTestWrapper } from '@/utils/test-providers';

import { useRealtime } from './realtime-provider';

let appStateListener: ((status: AppStateStatus) => void) | null = null;
beforeEach(() => {
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener as (status: AppStateStatus) => void;
    return { remove: () => (appStateListener = null) } as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(async () => {
  await tokens.clear();
  jest.restoreAllMocks();
});

function Probe() {
  return <Text>{useRealtime() ? 'has socket' : 'no socket'}</Text>;
}

describe('RealtimeProvider (inside AppProviders)', () => {
  it('connects once signed in, with the app in the foreground', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    await render(<Probe />, { wrapper: createTestWrapper() });

    expect(await screen.findByText('has socket')).toBeOnTheScreen();
    await waitFor(() => expect(fakeRealtime.connect).toHaveBeenCalled());
    expect(fakeRealtime.options?.url).toBeTruthy();
  });

  it('disconnects in the background (so pushes reach the phone) and connects again on return', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    await render(<Probe />, { wrapper: createTestWrapper() });
    await waitFor(() => expect(fakeRealtime.connect).toHaveBeenCalled());
    fakeRealtime.connect.mockClear();

    await act(async () => appStateListener?.('background'));
    expect(fakeRealtime.disconnect).toHaveBeenCalled();
    await act(async () => appStateListener?.('active'));
    expect(fakeRealtime.connect).toHaveBeenCalledTimes(1);
  });

  it('closes when the app shell goes away', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    const { unmount } = await render(<Probe />, { wrapper: createTestWrapper() });
    await waitFor(() => expect(fakeRealtime.connect).toHaveBeenCalled());

    await act(async () => unmount());
    expect(fakeRealtime.disconnect).toHaveBeenCalled();
    expect(appStateListener).toBeNull();
  });

  it('stays closed for a guest', async () => {
    await render(<Probe />, { wrapper: createTestWrapper() });
    await screen.findByText(/socket/);
    expect(fakeRealtime.connect).not.toHaveBeenCalled();
  });
});
