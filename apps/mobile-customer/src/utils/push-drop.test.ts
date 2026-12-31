import AsyncStorage from '@react-native-async-storage/async-storage';
import { unregisterForNotificationsAsync } from 'expo-notifications';

import { dropPushToken, PUSH_DROP_KEY, pushDropSettled, retryPushDrop } from './push-drop';

jest.mock('expo-notifications', () => ({ unregisterForNotificationsAsync: jest.fn(async () => undefined) }));
const unregister = jest.mocked(unregisterForNotificationsAsync);

beforeEach(() => AsyncStorage.clear());

describe('dropPushToken', () => {
  it('drops the phone token and leaves nothing to retry', async () => {
    await dropPushToken();
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(await AsyncStorage.getItem(PUSH_DROP_KEY)).toBeNull();
  });

  it('remembers a drop that failed (offline), and the retry finishes it', async () => {
    unregister.mockRejectedValueOnce(new Error('offline'));
    await expect(dropPushToken()).rejects.toThrow('offline');
    expect(await AsyncStorage.getItem(PUSH_DROP_KEY)).not.toBeNull();

    await retryPushDrop();
    expect(unregister).toHaveBeenCalledTimes(2);
    expect(await AsyncStorage.getItem(PUSH_DROP_KEY)).toBeNull();
  });
});

describe('retryPushDrop', () => {
  it('does nothing when no drop is waiting', async () => {
    await retryPushDrop();
    expect(unregister).not.toHaveBeenCalled();
  });
});

describe('pushDropSettled', () => {
  it('waits for a drop still running, so it cannot delete the next account’s new token', async () => {
    let finish = () => {};
    unregister.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    const drop = dropPushToken();
    let settled = false;
    const waiting = pushDropSettled().then(() => (settled = true));
    await new Promise((r) => setTimeout(r, 10));
    expect(settled).toBe(false);
    finish();
    await drop;
    await waiting;
    expect(settled).toBe(true);
  });

  it('settles even when the drop fails', async () => {
    unregister.mockRejectedValueOnce(new Error('offline'));
    const drop = dropPushToken().catch(() => undefined);
    await expect(pushDropSettled()).resolves.toBeUndefined();
    await drop;
  });
});
