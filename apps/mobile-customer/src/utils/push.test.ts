import { mockApi } from '@sernus/api-mocks';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { createPushChannels, registerForPush } from './push';
import { tokens } from './session';
import { server } from './test-server';

jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3, HIGH: 4 },
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getDevicePushTokenAsync: jest.fn(),
}));
const N = jest.mocked(Notifications);

const status = (granted: boolean, canAskAgain = true) => ({ granted, canAskAgain, status: granted ? 'granted' : 'undetermined', expires: 'never' }) as unknown as Notifications.NotificationPermissionsStatus;

let sent: unknown[] = [];

beforeEach(async () => {
  sent = [];
  jest.replaceProperty(Platform, 'OS', 'android');
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
  server.use(
    mockApi.put('/user/push-token', async ({ body }) => {
      sent.push(await body());
      return undefined;
    }),
  );
  N.getDevicePushTokenAsync.mockResolvedValue({ type: 'android', data: 'fcm-token-1' });
});
afterEach(() => tokens.clear());

describe('createPushChannels', () => {
  it('creates the four Android channels the API sends to, named in the app language', async () => {
    await createPushChannels((id) => `name:${id}`);
    expect(N.setNotificationChannelAsync.mock.calls).toEqual([
      ['bookings_quotes', { name: 'name:bookings_quotes', importance: 4 }],
      ['payments', { name: 'name:payments', importance: 4 }],
      ['chat', { name: 'name:chat', importance: 4 }],
      ['news', { name: 'name:news', importance: 3 }],
    ]);
  });

  it('does nothing off Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await createPushChannels((id) => id);
    expect(N.setNotificationChannelAsync).not.toHaveBeenCalled();
  });
});

describe('registerForPush', () => {
  it('asks once right after log in, then sends the phone token', async () => {
    N.getPermissionsAsync.mockResolvedValue(status(false));
    N.requestPermissionsAsync.mockResolvedValue(status(true));
    expect(await registerForPush({ ask: true })).toBe('registered');
    expect(N.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(sent).toEqual([{ token: 'fcm-token-1', platform: 'android' }]);
  });

  it('never asks on a plain start: no permission means no token', async () => {
    N.getPermissionsAsync.mockResolvedValue(status(false));
    expect(await registerForPush({ ask: false })).toBe('denied');
    expect(N.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it('sends the token on every start once allowed, without asking again', async () => {
    N.getPermissionsAsync.mockResolvedValue(status(true));
    expect(await registerForPush({ ask: false })).toBe('registered');
    expect(N.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
  });

  it('does not ask when Android will no longer show the prompt', async () => {
    N.getPermissionsAsync.mockResolvedValue(status(false, false));
    expect(await registerForPush({ ask: true })).toBe('denied');
    expect(N.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('skips push quietly when the build has no Firebase file (no token)', async () => {
    N.getPermissionsAsync.mockResolvedValue(status(true));
    N.getDevicePushTokenAsync.mockRejectedValue(new Error('Default FirebaseApp is not initialized'));
    expect(await registerForPush({ ask: false })).toBe('unavailable');
    expect(sent).toEqual([]);
  });
});
