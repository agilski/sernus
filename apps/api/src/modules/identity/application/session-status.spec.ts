import { describe, expect, it } from 'vitest';
import { InMemorySessions } from '../../../../test/fakes/identity.fakes.js';
import { Session } from '../domain/session.js';
import { SessionStatus } from './session-status.js';

const USER = '0190a000-0000-7000-8000-000000000c01';
const id = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const now = new Date('2026-12-14T03:00:00Z');

describe('SessionStatus (sockets re-check their login)', () => {
  it('only a session that is neither ended nor past its expiry is active', async () => {
    const sessions = new InMemorySessions();
    const live = Session.start({ id: id(1), userId: USER, kind: 'customer', now });
    const ended = Session.start({ id: id(2), userId: USER, kind: 'customer', now });
    ended.end('log_out', now);
    sessions.sessions.set(live.id, live.props());
    sessions.sessions.set(ended.id, ended.props());
    let clock = now;
    const status = new SessionStatus(sessions, { now: () => clock });
    expect(await status.activeOf([id(1), id(2), id(3)])).toEqual(new Set([id(1)]));
    clock = live.props().expiresAt;
    expect(await status.activeOf([id(1)])).toEqual(new Set());
  });
});
