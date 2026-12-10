import { DomainError } from '../../../shared/domain/errors.js';
import { aUser } from '../../../../test/builders/user.builder.js';
import {
  FakeAccessTokenSigner,
  FakeClock,
  InMemorySessions,
  InMemoryUserAccounts,
  fakeHasher,
} from '../../../../test/fakes/identity.fakes.js';
import { AuthenticateUseCase } from './authenticate.use-case.js';
import { LogInUseCase } from './log-in.use-case.js';
import { LogOutAllUseCase, LogOutUseCase } from './log-out.use-case.js';
import { RefreshSessionUseCase } from './refresh-session.use-case.js';
import { SessionIssuer } from './session-issuer.js';

const T0 = new Date('2026-12-10T03:00:00.000Z');
const PHONE = '+6281234567890';
const PASSWORD = 'secret-pass';

const setup = () => {
  const accounts = new InMemoryUserAccounts();
  const sessions = new InMemorySessions();
  const clock = new FakeClock(T0);
  const signer = new FakeAccessTokenSigner(clock);
  const issuer = new SessionIssuer(sessions, signer, clock);
  const user = aUser().withPhone(PHONE).verified().build();
  accounts.users.set(user.id, { ...user.props(), passwordHash: `hashed:${PASSWORD}` });
  return {
    accounts,
    sessions,
    clock,
    user,
    logIn: new LogInUseCase(accounts, fakeHasher, issuer, clock),
    refresh: new RefreshSessionUseCase(sessions, signer, clock),
    logOut: new LogOutUseCase(sessions, clock),
    logOutAll: new LogOutAllUseCase(sessions, clock),
    authenticate: new AuthenticateUseCase(signer, sessions, clock),
  };
};

const rejection = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) return { code: error.code, details: error.details };
    throw error;
  }
  throw new Error('expected a domain error');
};

describe('LogInUseCase (CA-09, CA-10)', () => {
  it('logs in with phone and password: a 15-minute access token and a 30-day refresh token', async () => {
    const { logIn, user, sessions } = setup();
    const session = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    expect(session).toMatchObject({
      userId: user.id,
      accessTokenExpiresAt: '2026-12-10T03:15:00.000Z',
      refreshTokenExpiresAt: '2027-01-09T03:00:00.000Z',
    });
    expect(session.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sessions.forUser(user.id)).toHaveLength(1);
    expect([...sessions.tokens.values()][0]?.tokenHash).not.toBe(session.refreshToken);
  });

  it('answers the same for a wrong password, an unknown phone and an unverified account', async () => {
    const { logIn, accounts } = setup();
    const unverified = aUser().withId('0193b6f2-7c1e-7000-8000-00000000a002').withPhone('+6281299990000').build();
    accounts.users.set(unverified.id, { ...unverified.props(), passwordHash: `hashed:${PASSWORD}` });

    for (const attempt of [
      { phone: PHONE, password: 'wrong-pass' },
      { phone: '+6281211112222', password: PASSWORD },
      { phone: '+6281299990000', password: PASSWORD },
    ]) {
      expect(await rejection(logIn.execute('customer', attempt))).toEqual({ code: 'INVALID_CREDENTIALS', details: undefined });
    }
  });

  it('keeps customer and staff accounts apart', async () => {
    const { logIn } = setup();
    expect((await rejection(logIn.execute('staff', { phone: PHONE, password: PASSWORD }))).code).toBe('INVALID_CREDENTIALS');
  });

  it('pauses log in for 15 minutes after 5 wrong passwords, even for the right one', async () => {
    const { logIn, clock } = setup();
    for (let i = 0; i < 4; i++) await rejection(logIn.execute('customer', { phone: PHONE, password: 'wrong-pass' }));
    expect(await rejection(logIn.execute('customer', { phone: PHONE, password: 'wrong-pass' }))).toEqual({
      code: 'LOG_IN_LOCKED',
      details: { retryAt: '2026-12-10T03:15:00.000Z' },
    });
    expect((await rejection(logIn.execute('customer', { phone: PHONE, password: PASSWORD }))).code).toBe('LOG_IN_LOCKED');

    clock.advanceMinutes(15);
    await expect(logIn.execute('customer', { phone: PHONE, password: PASSWORD })).resolves.toBeDefined();
  });

  it('a right password clears the wrong-password count', async () => {
    const { logIn, accounts, user } = setup();
    await rejection(logIn.execute('customer', { phone: PHONE, password: 'wrong-pass' }));
    await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    expect(accounts.users.get(user.id)?.failedLogIns).toBe(0);
  });
});

describe('RefreshSessionUseCase', () => {
  it('swaps the refresh token for a new pair and slides the 30 days', async () => {
    const { logIn, refresh, clock } = setup();
    const first = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    clock.advanceMinutes(60 * 24);
    const next = await refresh.execute({ refreshToken: first.refreshToken });
    expect(next.refreshToken).not.toBe(first.refreshToken);
    expect(next).toMatchObject({
      userId: first.userId,
      accessTokenExpiresAt: '2026-12-11T03:15:00.000Z',
      refreshTokenExpiresAt: '2027-01-10T03:00:00.000Z',
    });
  });

  it('a refresh token used twice ends the session: the copy and the real one both stop working', async () => {
    const { logIn, refresh, sessions, user } = setup();
    const first = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    const second = await refresh.execute({ refreshToken: first.refreshToken });

    expect((await rejection(refresh.execute({ refreshToken: first.refreshToken }))).code).toBe('SESSION_ENDED');
    expect((await rejection(refresh.execute({ refreshToken: second.refreshToken }))).code).toBe('SESSION_ENDED');
    expect(sessions.forUser(user.id)[0]).toMatchObject({ endReason: 'token_reuse' });
  });

  it('refuses an unknown token', async () => {
    const { refresh } = setup();
    expect((await rejection(refresh.execute({ refreshToken: 'x'.repeat(43) }))).code).toBe('SESSION_ENDED');
  });

  it('refuses after 30 days without use', async () => {
    const { logIn, refresh, clock } = setup();
    const { refreshToken } = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    clock.advanceMinutes(30 * 24 * 60);
    expect((await rejection(refresh.execute({ refreshToken }))).code).toBe('SESSION_ENDED');
  });
});

describe('Log out (CA-20)', () => {
  it('ends this device only', async () => {
    const { logIn, logOut, refresh } = setup();
    const phone1 = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    const phone2 = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    await logOut.execute({ refreshToken: phone1.refreshToken });
    expect((await rejection(refresh.execute({ refreshToken: phone1.refreshToken }))).code).toBe('SESSION_ENDED');
    await expect(refresh.execute({ refreshToken: phone2.refreshToken })).resolves.toBeDefined();
  });

  it('is quiet for an unknown or already ended session', async () => {
    const { logOut } = setup();
    await expect(logOut.execute({ refreshToken: 'x'.repeat(43) })).resolves.toBeUndefined();
  });

  it('log out of all devices ends every session (lost phone)', async () => {
    const { logIn, logOutAll, refresh, sessions, user } = setup();
    const phone1 = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    const phone2 = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    await logOutAll.execute({ refreshToken: phone2.refreshToken });
    expect((await rejection(refresh.execute({ refreshToken: phone1.refreshToken }))).code).toBe('SESSION_ENDED');
    expect(sessions.forUser(user.id).map((s) => s.endReason)).toEqual(['log_out_all', 'log_out_all']);
  });

  it('log out of all devices needs a token that still works', async () => {
    const { logIn, logOutAll, refresh, sessions, user } = setup();
    const first = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    await refresh.execute({ refreshToken: first.refreshToken });
    // An old, already used token: treated as a copy, so it ends that session but not the others.
    const other = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    expect((await rejection(logOutAll.execute({ refreshToken: first.refreshToken }))).code).toBe('SESSION_ENDED');
    expect(sessions.forUser(user.id).filter((s) => !s.endedAt)).toHaveLength(1);
    await expect(refresh.execute({ refreshToken: other.refreshToken })).resolves.toBeDefined();
  });
});

describe('AuthenticateUseCase (roadmap 1.3: every request checks its session)', () => {
  it('names the user, kind and session of a working access token', async () => {
    const { logIn, authenticate, user } = setup();
    const { accessToken } = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    const current = await authenticate.execute(accessToken);
    expect(current).toEqual({ userId: user.id, kind: 'customer', sessionId: expect.any(String) });
  });

  it('refuses the access token as soon as its device logs out, not 15 minutes later', async () => {
    const { logIn, logOut, authenticate } = setup();
    const { accessToken, refreshToken } = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    await logOut.execute({ refreshToken });
    expect((await rejection(authenticate.execute(accessToken))).code).toBe('SESSION_ENDED');
  });

  it('refuses every device after log out of all devices', async () => {
    const { logIn, logOutAll, authenticate } = setup();
    const phone1 = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    const phone2 = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    await logOutAll.execute({ refreshToken: phone2.refreshToken });
    expect((await rejection(authenticate.execute(phone1.accessToken))).code).toBe('SESSION_ENDED');
    expect((await rejection(authenticate.execute(phone2.accessToken))).code).toBe('SESSION_ENDED');
  });

  it('refuses the access token once a copied refresh token ends the session', async () => {
    const { logIn, refresh, authenticate } = setup();
    const first = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    const second = await refresh.execute({ refreshToken: first.refreshToken });
    await rejection(refresh.execute({ refreshToken: first.refreshToken }));
    expect((await rejection(authenticate.execute(second.accessToken))).code).toBe('SESSION_ENDED');
  });

  it('keeps an older access token of the session working after a refresh', async () => {
    const { logIn, refresh, authenticate, user } = setup();
    const first = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    await refresh.execute({ refreshToken: first.refreshToken });
    await expect(authenticate.execute(first.accessToken)).resolves.toMatchObject({ userId: user.id });
  });

  it('asks for a refresh when the access token is past its 15 minutes', async () => {
    const { logIn, authenticate, clock } = setup();
    const { accessToken } = await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    clock.advanceMinutes(15);
    expect((await rejection(authenticate.execute(accessToken))).code).toBe('ACCESS_TOKEN_EXPIRED');
  });

  it('refuses a token it cannot read, and one naming a session that does not exist', async () => {
    const { authenticate, user } = setup();
    expect((await rejection(authenticate.execute('nonsense'))).code).toBe('UNAUTHENTICATED');
    const unknown = `access:${user.id}:customer:0193b6f2-7c1e-7000-8000-00000000dead:${T0.getTime() + 60_000}`;
    expect((await rejection(authenticate.execute(unknown))).code).toBe('SESSION_ENDED');
  });

  it('refuses a token whose user or kind does not match its session', async () => {
    const { logIn, authenticate, sessions, user } = setup();
    await logIn.execute('customer', { phone: PHONE, password: PASSWORD });
    const sid = sessions.forUser(user.id)[0]!.id;
    const exp = T0.getTime() + 60_000;
    expect((await rejection(authenticate.execute(`access:${user.id}:staff:${sid}:${exp}`))).code).toBe('UNAUTHENTICATED');
    const other = '0193b6f2-7c1e-7000-8000-00000000beef';
    expect((await rejection(authenticate.execute(`access:${other}:customer:${sid}:${exp}`))).code).toBe('UNAUTHENTICATED');
  });
});
