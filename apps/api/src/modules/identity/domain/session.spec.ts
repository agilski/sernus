import { DomainError } from '../../../shared/domain/errors.js';
import { Session, SESSION_TTL_MS, type RefreshTokenProps } from './session.js';

const T0 = new Date('2026-12-10T03:00:00.000Z');
const at = (days: number) => new Date(T0.getTime() + days * 24 * 60 * 60_000);

const start = () =>
  Session.start({ id: '0193b6f2-7c1e-7000-8000-00000000e001', userId: '0193b6f2-7c1e-7000-8000-00000000a001', kind: 'customer', now: T0 });

const token = (overrides: Partial<RefreshTokenProps> = {}): RefreshTokenProps => ({
  id: '0193b6f2-7c1e-7000-8000-00000000f001',
  sessionId: '0193b6f2-7c1e-7000-8000-00000000e001',
  tokenHash: 'hash-1',
  createdAt: T0,
  usedAt: null,
  ...overrides,
});

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof DomainError) return error.code;
    throw error;
  }
  return undefined;
};

describe('Session.start', () => {
  it('lasts 30 days from now', () => {
    expect(start().props()).toMatchObject({ createdAt: T0, lastUsedAt: T0, expiresAt: new Date(T0.getTime() + SESSION_TTL_MS), endedAt: null });
    expect(SESSION_TTL_MS).toBe(30 * 24 * 60 * 60_000);
  });
});

describe('Session.refresh (rotating refresh tokens)', () => {
  it('uses up the presented token and slides the 30 days from now', () => {
    const session = start();
    const used = session.refresh(token(), at(10));
    expect(used.usedAt).toEqual(at(10));
    expect(session.props()).toMatchObject({ lastUsedAt: at(10), expiresAt: at(40) });
  });

  it('a token used before means it was copied: ends the session (reuse detection)', () => {
    const session = start();
    expect(code(() => session.refresh(token({ usedAt: at(1) }), at(2)))).toBe('SESSION_ENDED');
    expect(session.props()).toMatchObject({ endedAt: at(2), endReason: 'token_reuse' });
  });

  it('refuses after 30 days without use', () => {
    expect(code(() => start().refresh(token(), at(30)))).toBe('SESSION_ENDED');
  });

  it('refuses once logged out', () => {
    const session = start();
    session.end('log_out', at(1));
    expect(code(() => session.refresh(token(), at(2)))).toBe('SESSION_ENDED');
  });
});

describe('Session.end', () => {
  it('keeps the first reason when ended twice', () => {
    const session = start();
    session.end('token_reuse', at(1));
    session.end('log_out', at(2));
    expect(session.props()).toMatchObject({ endedAt: at(1), endReason: 'token_reuse' });
  });
});
