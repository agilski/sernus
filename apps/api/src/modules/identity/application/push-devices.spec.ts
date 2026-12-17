import { describe, expect, it } from 'vitest';
import { InMemoryPushTokens } from '../../../../test/fakes/identity.fakes.js';
import { PushDevices } from './push-devices.js';

const now = new Date('2026-12-17T03:00:00Z');
const U1 = '0190a000-0000-7000-8000-000000000a01';
const U2 = '0190a000-0000-7000-8000-000000000a02';
const S = (n: number) => `0190a000-0000-7000-8000-0000000005${String(n).padStart(2, '0')}`;

describe('PushDevices (exported for notifications, 10.2)', () => {
  it('lists the devices of these accounts whose sessions are still active, saying which are staff', async () => {
    const tokens = new InMemoryPushTokens();
    await tokens.register({ id: S(91), userId: U1, sessionId: S(1), token: 'tok-1', platform: 'android', now });
    await tokens.register({ id: S(92), userId: U2, sessionId: S(2), token: 'tok-2', platform: 'ios', now });
    await tokens.register({ id: S(93), userId: U2, sessionId: S(3), token: 'tok-3', platform: 'android', now });
    tokens.staff.add(U2);
    tokens.ended.add(S(3));
    const devices = await new PushDevices(tokens, { now: () => now }).devicesOf([U1, U2]);
    expect(devices).toEqual([
      { userId: U1, sessionId: S(1), token: 'tok-1', platform: 'android', staff: false },
      { userId: U2, sessionId: S(2), token: 'tok-2', platform: 'ios', staff: true },
    ]);
  });

  it('forgets tokens FCM says are no longer valid', async () => {
    const tokens = new InMemoryPushTokens();
    await tokens.register({ id: S(91), userId: U1, sessionId: S(1), token: 'tok-1', platform: 'android', now });
    const devices = new PushDevices(tokens, { now: () => now });
    await devices.forget(['tok-1', 'unknown']);
    expect(await devices.devicesOf([U1])).toEqual([]);
  });
});
