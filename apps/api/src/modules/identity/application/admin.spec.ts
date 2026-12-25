import { RuleViolationError, UnauthorizedError } from '../../../shared/domain/errors.js';
import { aUser } from '../../../../test/builders/user.builder.js';
import {
  FakeAccessTokenSigner,
  FakeClock,
  FakeEmailSender,
  InMemoryAdminAuditLog,
  InMemoryEmailLinks,
  InMemorySessions,
  InMemoryUserAccounts,
  fakeHasher,
} from '../../../../test/fakes/identity.fakes.js';
import { AdminLogInUseCase } from './admin-log-in.use-case.js';
import { CreateAdminUseCase } from './create-admin.use-case.js';
import { ForgotPasswordUseCase } from './forgot-password.use-case.js';
import { ResetPasswordUseCase } from './reset-password.use-case.js';
import { SendEmailLinkUseCase } from './send-email-link.use-case.js';
import { SessionIssuer } from './session-issuer.js';

const T0 = new Date('2026-12-10T03:00:00.000Z');
const EMAIL = 'ops@sernus.id';
const PASSWORD = 'a-long-admin-pass';

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof RuleViolationError || error instanceof UnauthorizedError) return error.code;
    throw error;
  }
  throw new Error('expected an error');
};

const setup = async () => {
  const accounts = new InMemoryUserAccounts();
  const sessions = new InMemorySessions();
  const audit = new InMemoryAdminAuditLog();
  const clock = new FakeClock(T0);
  const create = new CreateAdminUseCase(accounts, fakeHasher, audit, clock);
  const logIn = new AdminLogInUseCase(accounts, fakeHasher, new SessionIssuer(sessions, new FakeAccessTokenSigner(clock), clock), audit, clock);
  const { adminId } = await create.execute({ email: EMAIL, name: 'Zahid', password: PASSWORD });
  return { accounts, sessions, audit, clock, create, logIn, adminId };
};

describe('Create a Sernus admin (admin command)', () => {
  it('stores the admin with a hashed password and records it in the admin log', async () => {
    const t = await setup();
    expect(t.accounts.users.get(t.adminId)).toMatchObject({ kind: 'admin', email: EMAIL, phone: null, passwordHash: `hashed:${PASSWORD}` });
    expect(t.audit.entries).toEqual([{ adminId: null, action: 'admin.created', targetType: 'admin', targetId: t.adminId, at: T0 }]);
  });

  it('refuses a second admin with the same email', async () => {
    const t = await setup();
    expect(await codeOf(t.create.execute({ email: EMAIL, name: 'Other', password: PASSWORD }))).toBe('ADMIN_EXISTS');
  });
});

describe('Sernus admin log in (SA-01)', () => {
  it('logs in with email and password, and records it with the session', async () => {
    const t = await setup();
    const session = await t.logIn.execute({ email: EMAIL, password: PASSWORD });
    expect(session.userId).toBe(t.adminId);
    const [started] = t.sessions.forUser(t.adminId);
    expect(started).toMatchObject({ kind: 'admin' });
    expect(t.audit.entries.at(-1)).toEqual({ adminId: t.adminId, action: 'admin.logged_in', targetType: 'session', targetId: started!.id, at: T0 });
  });

  it('a wrong password is refused and recorded; the 5th pauses log in, and tries while paused are recorded too', async () => {
    const t = await setup();
    for (let i = 0; i < 4; i++) expect(await codeOf(t.logIn.execute({ email: EMAIL, password: 'wrong' }))).toBe('INVALID_CREDENTIALS');
    expect(await codeOf(t.logIn.execute({ email: EMAIL, password: 'wrong' }))).toBe('LOG_IN_LOCKED');
    expect(await codeOf(t.logIn.execute({ email: EMAIL, password: PASSWORD }))).toBe('LOG_IN_LOCKED');
    expect(t.audit.actions().slice(1)).toEqual([...Array(5).fill('admin.log_in_failed'), 'admin.log_in_locked']);
    expect(t.sessions.sessions.size).toBe(0);
  });

  it('an unknown email gets the same answer and writes nothing', async () => {
    const t = await setup();
    expect(await codeOf(t.logIn.execute({ email: 'nobody@sernus.id', password: PASSWORD }))).toBe('INVALID_CREDENTIALS');
    expect(t.audit.actions()).toEqual(['admin.created']);
  });

  it('a customer account with the same email and password is not an admin', async () => {
    const t = await setup();
    const customer = aUser().withId('0193b6f2-7c1e-7000-8000-00000000c001').withEmail('c@sernus.id').verified().emailConfirmed().build();
    customer.changePassword(`hashed:${PASSWORD}`);
    t.accounts.add(customer);
    expect(await codeOf(t.logIn.execute({ email: 'c@sernus.id', password: PASSWORD }))).toBe('INVALID_CREDENTIALS');
  });
});

describe('Sernus admin forgot password', () => {
  it('a reset link goes to the admin email, and the reset is recorded in the admin log', async () => {
    const t = await setup();
    const links = new InMemoryEmailLinks(t.accounts);
    const emails = new FakeEmailSender();
    await new ForgotPasswordUseCase(t.accounts, t.clock).execute('admin', { email: EMAIL });
    const [event] = t.accounts.outbox;
    expect(event).toMatchObject({ type: 'PasswordResetRequested', payload: { userId: t.adminId } });

    await new SendEmailLinkUseCase(t.accounts, links, emails, t.clock).execute({ eventId: 'e1', userId: t.adminId, purpose: 'reset_password' });
    expect(emails.sent).toMatchObject([{ to: EMAIL, kind: 'admin' }]);

    const issuer = new SessionIssuer(t.sessions, new FakeAccessTokenSigner(t.clock), t.clock);
    await new ResetPasswordUseCase(t.accounts, links, t.sessions, issuer, fakeHasher, t.audit, t.clock).execute({ token: emails.sent[0]!.token, password: 'a-newer-admin-pass' });
    expect(t.accounts.users.get(t.adminId)?.passwordHash).toBe('hashed:a-newer-admin-pass');
    // Setting the password logs this browser in, and the admin log records both.
    const [session] = t.sessions.forUser(t.adminId).filter((s) => !s.endedAt);
    expect(t.audit.entries.slice(-2)).toEqual([
      { adminId: t.adminId, action: 'admin.password_reset', at: T0 },
      { adminId: t.adminId, action: 'admin.logged_in', targetType: 'session', targetId: session!.id, at: T0 },
    ]);
  });
});
