import { mockApi } from '@sernus/api-mocks';
import { useAuth } from '@sernus/mobile-core';
import { onlineManager } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';

import { notificationKeys } from '@/utils/query-keys';
import { tokens } from '@/utils/session';
import { createTestWrapper, testQueryClient } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { usePush } from './use-push';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);
jest.mock('@/utils/push', () => ({ createPushChannels: jest.fn(async () => undefined), registerForPush: jest.fn(async () => 'registered'), sendPushToken: jest.fn(async () => undefined) }));
jest.mock('@/utils/push-drop', () => ({ dropPushToken: jest.fn(async () => undefined), retryPushDrop: jest.fn(async () => undefined), pushDropSettled: jest.fn(async () => undefined) }));
jest.mock('expo-notifications', () => {
  const listeners: Record<string, ((event: unknown) => void)[]> = { response: [], received: [], token: [] };
  const add = (kind: string) => (fn: (event: unknown) => void) => {
    listeners[kind]!.push(fn);
    return { remove: () => (listeners[kind] = listeners[kind]!.filter((l) => l !== fn)) };
  };
  return {
    listeners,
    setNotificationHandler: jest.fn(),
    dismissAllNotificationsAsync: jest.fn(async () => undefined),
    getLastNotificationResponseAsync: jest.fn(async () => null),
    addNotificationResponseReceivedListener: add('response'),
    addNotificationReceivedListener: add('received'),
    addPushTokenListener: add('token'),
  };
});
const push = jest.requireMock<typeof import('@/utils/push')>('@/utils/push');
const drop = jest.requireMock<typeof import('@/utils/push-drop')>('@/utils/push-drop');
const N = jest.mocked(Notifications);
const listeners = (jest.requireMock('expo-notifications') as { listeners: Record<string, ((event: unknown) => void)[]> }).listeners;

const NOTIFICATION = '0190a000-0000-7000-8000-0000000000f1';
const BOOKING = '0190a000-0000-7000-8000-0000000000aa';
const tap = (data: Record<string, unknown>, identifier = 'n-1') => ({ actionIdentifier: 'default', notification: { request: { identifier, content: { data } } } });
const bookingPush = { notificationId: NOTIFICATION, kind: 'update', category: 'booking', linkType: 'booking', linkId: BOOKING };

let reads: unknown[] = [];
let unmount: (() => void) | null = null;

beforeEach(() => {
  reads = [];
  for (const kind of Object.keys(listeners)) listeners[kind] = [];
  server.use(
    mockApi.get('/notifications/summary', { bellCount: 0, dots: {} }),
    mockApi.post('/auth/log-out', () => undefined),
    mockApi.post('/notifications/read', async ({ body }) => {
      reads.push(await body());
      return { bellCount: 0, dots: {} };
    }),
  );
});
afterEach(async () => {
  await act(async () => unmount?.());
  unmount = null;
  await tokens.clear();
});

const start = async (qc = testQueryClient()) => {
  const view = await renderHook(
    () => {
      usePush();
      return useAuth();
    },
    { wrapper: createTestWrapper(qc) },
  );
  unmount = view.unmount;
  return view;
};

describe('usePush', () => {
  it('asks for the permission right after log in, not on a plain start', async () => {
    const { result } = await start();
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    expect(push.registerForPush).not.toHaveBeenCalled();

    await act(() => result.current.signIn({ accessToken: 'a1', refreshToken: 'r1' }));
    await waitFor(() => expect(push.registerForPush).toHaveBeenCalledWith({ ask: true }));
    expect(push.createPushChannels).toHaveBeenCalled();
  });

  it('sends the token without asking when the app starts logged in', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    await start();
    await waitFor(() => expect(push.registerForPush).toHaveBeenCalledWith({ ask: false }));
  });

  it('registers again when someone logs in over the saved session (the old token was dropped)', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    const { result } = await start();
    await waitFor(() => expect(push.registerForPush).toHaveBeenCalledWith({ ask: false }));
    await act(() => result.current.signIn({ accessToken: 'a2', refreshToken: 'r2' }));
    await waitFor(() => expect(push.registerForPush).toHaveBeenLastCalledWith({ ask: true }));
    expect(push.registerForPush).toHaveBeenCalledTimes(2);
  });

  it('sends a changed token while logged in', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    await start();
    await waitFor(() => expect(listeners.token).toHaveLength(1));
    await act(async () => listeners.token![0]!({ type: 'android', data: 'fcm-token-2' }));
    expect(push.sendPushToken).toHaveBeenCalledWith('fcm-token-2');
  });

  it('opens the line a tapped push is about and marks it read', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    await start();
    await waitFor(() => expect(listeners.response).toHaveLength(1));
    await act(async () => listeners.response![0]!(tap(bookingPush)));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: BOOKING } });
    await waitFor(() => expect(reads).toEqual([{ ids: [NOTIFICATION] }]));
  });

  it('opens the push that started the app, once', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    N.getLastNotificationResponseAsync.mockResolvedValueOnce(tap({ ...bookingPush, linkType: 'conversation' }, 'cold') as unknown as Notifications.NotificationResponse);
    await start();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: BOOKING } }));
    await act(async () => listeners.response![0]!(tap({ ...bookingPush, linkType: 'conversation' }, 'cold')));
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('ignores a push it cannot read', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    await start();
    await waitFor(() => expect(listeners.response).toHaveLength(1));
    await act(async () => listeners.response![0]!(tap({ hello: 'world' })));
    expect(router.push).not.toHaveBeenCalled();
  });

  it('keeps a push that arrives with the app open silent, and refreshes the bell', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    const qc = testQueryClient();
    await start(qc);
    await waitFor(() => expect(listeners.received).toHaveLength(1));
    const handler = N.setNotificationHandler.mock.calls.at(-1)![0]!;
    await expect(handler.handleNotification({} as Notifications.Notification)).resolves.toMatchObject({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false });
    qc.setQueryData(notificationKeys.summary, { bellCount: 0, dots: {} });
    await act(async () => listeners.received![0]!({}));
    expect(qc.getQueryState(notificationKeys.summary)?.isInvalidated).toBe(true);
  });

  it('while logged out, finishes a token drop that failed, on start and when back online', async () => {
    const { result } = await start();
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    await waitFor(() => expect(drop.retryPushDrop).toHaveBeenCalledTimes(1));
    await act(async () => onlineManager.setOnline(false));
    await act(async () => onlineManager.setOnline(true));
    await waitFor(() => expect(drop.retryPushDrop).toHaveBeenCalledTimes(2));
  });

  it('waits for a token drop still running before registering the new account', async () => {
    const order: string[] = [];
    jest.mocked(drop.pushDropSettled).mockImplementation(async () => void order.push('settled'));
    jest.mocked(drop.retryPushDrop).mockImplementation(async () => void order.push('retry'));
    jest.mocked(push.registerForPush).mockImplementation(async () => (order.push('register'), 'registered'));
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    await start();
    await waitFor(() => expect(order).toEqual(['settled', 'retry', 'register']));
  });

  it('registers again when the phone comes back online while logged in', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    await start();
    await waitFor(() => expect(push.registerForPush).toHaveBeenCalledTimes(1));
    await act(async () => onlineManager.setOnline(false));
    await act(async () => onlineManager.setOnline(true));
    await waitFor(() => expect(push.registerForPush).toHaveBeenCalledTimes(2));
    expect(push.registerForPush).toHaveBeenLastCalledWith({ ask: false });
  });

  it('does nothing for guests', async () => {
    const { result } = await start();
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    expect(listeners.response).toHaveLength(0);
    expect(push.registerForPush).not.toHaveBeenCalled();
  });
});
