import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { aUser } from '../../../../test/builders/user.builder.js';
import {
  FakeClock,
  FakeDeletionChecks,
  FakeEmailSender,
  FakeMemberships,
  InMemoryAdminAuditLog,
  InMemoryEmailLinks,
  InMemoryUserAccounts,
} from '../../../../test/fakes/identity.fakes.js';
import { User } from '../domain/user.js';
import { AccountSupportUseCase } from './account-support.js';
import { SendEmailLinkUseCase } from './send-email-link.use-case.js';

const T0 = new Date('2026-12-10T03:00:00.000Z');
const ADMIN = '0193b6f2-7c1e-7000-8000-00000000ad01';

const rejection = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof RuleViolationError) return { code: error.code, details: error.details };
    throw error;
  }
  throw new Error('expected a rule violation');
};

const setup = () => {
  const accounts = new InMemoryUserAccounts();
  const links = new InMemoryEmailLinks(accounts);
  const checks = new FakeDeletionChecks();
  const memberships = new FakeMemberships();
  const clock = new FakeClock(T0);
  const emails = new FakeEmailSender();
  const auditLog = new InMemoryAdminAuditLog();
  const customer = aUser().verified().withName('Siti Rahma').withEmail('siti@example.com').emailConfirmed().build();
  const staff = aUser().withId('0193b6f2-7c1e-7000-8000-00000000a002').withKind('staff').verified().withPhone('+6281311112222').withName('Budi Santoso').withEmail('budi@example.com').build();
  accounts.add(customer).add(staff);
  return {
    accounts, links, checks, memberships, clock, emails, auditLog, customer, staff,
    support: new AccountSupportUseCase(accounts, links, checks, memberships, clock, auditLog),
    sendLink: new SendEmailLinkUseCase(accounts, links, emails, clock),
  };
};

describe('Find an account (S01 Accounts, 13.3)', () => {
  it('by phone in any form, by exact email, or by part of a name; contacts masked', async () => {
    const t = setup();
    expect((await t.support.search({ q: '0812-3456-7890' })).map((a) => a.id)).toEqual([t.customer.id]);
    expect((await t.support.search({ q: 'BUDI@example.com' })).map((a) => a.id)).toEqual([t.staff.id]);
    expect((await t.support.search({ q: 'budi@' })).map((a) => a.id)).toEqual([]);
    const [hit] = await t.support.search({ q: 'rahm' });
    expect(hit).toEqual({
      id: t.customer.id,
      kind: 'customer',
      name: 'Siti Rahma',
      phone: '+6281*****7890',
      email: 's***@example.com',
      createdAt: t.customer.props().createdAt.toISOString(),
    });
  });

  it('never finds a Sernus admin or a sign-up that was never verified', async () => {
    const t = setup();
    t.accounts.add(User.createAdmin({ id: ADMIN, email: 'siti.admin@sernus.id', name: 'Siti Admin', passwordHash: 'h', now: T0 }));
    t.accounts.add(aUser().withId('0193b6f2-7c1e-7000-8000-00000000a0ff').withPhone('+6281355556666').withName('Siti Unverified').build());
    expect((await t.support.search({ q: 'siti' })).map((a) => a.id)).toEqual([t.customer.id]);
    await expect(t.support.get(ADMIN)).rejects.toThrow(NotFoundError);
  });

  it('an account shows its team, its lock and what would block deleting it', async () => {
    const t = setup();
    t.memberships.set(t.staff.id, { orgId: '0193b6f2-7c1e-7000-8000-0000000000aa', role: 'admin' });
    t.checks.blockers.set(t.staff.id, 'in_team');
    expect(await t.support.get(t.staff.id)).toMatchObject({
      kind: 'staff',
      emailConfirmed: false,
      pendingEmail: null,
      logInLockedUntil: null,
      team: { orgId: '0193b6f2-7c1e-7000-8000-0000000000aa', role: 'admin' },
      deletionBlocker: 'in_team',
    });
  });
});

describe('Unlock log in (13.3)', () => {
  it('ends the pause and records who did it and how they checked', async () => {
    const t = setup();
    const user = (await t.accounts.findById(t.customer.id))!;
    for (let i = 0; i < 5; i++) user.startLogInAttempt(T0);
    await t.accounts.saveLogInAttempt(user);
    expect((await t.support.get(t.customer.id)).logInLockedUntil).not.toBeNull();

    const view = await t.support.unlock(ADMIN, t.customer.id, { check: 'phone_call' });
    expect(view.logInLockedUntil).toBeNull();
    expect(t.accounts.users.get(t.customer.id)).toMatchObject({ failedLogIns: 0, logInLockedUntil: null });
    expect(t.accounts.audits).toEqual([
      { adminId: ADMIN, action: 'account.unlocked', targetType: 'user', targetId: t.customer.id, details: { check: 'phone_call' }, at: T0 },
    ]);
  });

  it('NOT_LOCKED when nothing is paused, and nothing is recorded', async () => {
    const t = setup();
    expect((await rejection(t.support.unlock(ADMIN, t.customer.id, { check: 'phone_call' }))).code).toBe('NOT_LOCKED');
    expect(t.accounts.audits).toEqual([]);
  });

  it('Owner confirmed is not a check for a customer', async () => {
    const t = setup();
    expect((await rejection(t.support.unlock(ADMIN, t.customer.id, { check: 'owner_confirmed' }))).code).toBe('SUPPORT_CHECK_NOT_ENOUGH');
  });
});

describe('Change the email (13.3)', () => {
  it('applies at once, unconfirmed; a link goes to the new email and a notice to the old one', async () => {
    const t = setup();
    const view = await t.support.changeEmail(ADMIN, t.customer.id, { check: 'id_document', email: 'siti.new@example.com' });
    expect(view).toMatchObject({ email: 's***@example.com', emailConfirmed: false, pendingEmail: null });
    expect(t.accounts.users.get(t.customer.id)).toMatchObject({ email: 'siti.new@example.com', emailConfirmedAt: null });
    const [notice] = [...t.accounts.notices.values()];
    expect(notice).toMatchObject({ userId: t.customer.id, oldEmail: 'siti@example.com', sentAt: null });
    expect(t.accounts.outbox.map((e) => e.type)).toEqual(['EmailConfirmationRequested', 'EmailChangedBySupport']);
    expect(t.accounts.audits).toEqual([
      {
        adminId: ADMIN,
        action: 'account.email_changed',
        targetType: 'user',
        targetId: t.customer.id,
        details: { check: 'id_document', oldEmailNotified: true },
        at: T0,
      },
    ]);
    // The confirmation link goes to the new email.
    await t.sendLink.execute({ eventId: 'e1', userId: t.customer.id, purpose: 'confirm_email' });
    expect(t.emails.sent.at(-1)!.to).toBe('siti.new@example.com');
  });

  it('a staff email needs the Owner or an ID document', async () => {
    const t = setup();
    t.memberships.set(t.staff.id, { orgId: '0193b6f2-7c1e-7000-8000-0000000000aa', role: 'operator' });
    expect((await rejection(t.support.changeEmail(ADMIN, t.staff.id, { check: 'phone_call', email: 'b2@example.com' }))).code).toBe(
      'SUPPORT_CHECK_NOT_ENOUGH',
    );
    await t.support.changeEmail(ADMIN, t.staff.id, { check: 'owner_confirmed', email: 'b2@example.com' });
    expect(t.accounts.users.get(t.staff.id)!.email).toBe('b2@example.com');
    // Budi's old email was never confirmed: no notice.
    expect(t.accounts.notices.size).toBe(0);
  });

  it('refuses an email another account of the kind confirmed, and the same email', async () => {
    const t = setup();
    const other = aUser().withId('0193b6f2-7c1e-7000-8000-00000000a0ee').withPhone('+6281377778888').verified().withEmail('taken@example.com').emailConfirmed().build();
    t.accounts.add(other);
    expect((await rejection(t.support.changeEmail(ADMIN, t.customer.id, { check: 'id_document', email: 'taken@example.com' }))).code).toBe('EMAIL_TAKEN');
    expect((await rejection(t.support.changeEmail(ADMIN, t.customer.id, { check: 'id_document', email: 'siti@example.com' }))).code).toBe('EMAIL_UNCHANGED');
  });

  it('keeps to the link send limits', async () => {
    const t = setup();
    await t.support.changeEmail(ADMIN, t.staff.id, { check: 'id_document', email: 'b2@example.com' });
    await t.sendLink.execute({ eventId: 'e1', userId: t.staff.id, purpose: 'confirm_email' });
    const refused = await rejection(t.support.changeEmail(ADMIN, t.staff.id, { check: 'id_document', email: 'b3@example.com' }));
    expect(refused.code).toBe('EMAIL_RESEND_TOO_SOON');
  });
});

describe('Owner confirmed (security review of 13.3)', () => {
  it('is refused for the Owner themselves and for staff with no team; an ID document still works', async () => {
    const t = setup();
    // Budi has no team yet.
    expect((await rejection(t.support.unlock(ADMIN, t.staff.id, { check: 'owner_confirmed' }))).code).toBe('SUPPORT_CHECK_NOT_ENOUGH');
    t.memberships.set(t.staff.id, { orgId: '0193b6f2-7c1e-7000-8000-0000000000aa', role: 'owner' });
    expect((await rejection(t.support.changeEmail(ADMIN, t.staff.id, { check: 'owner_confirmed', email: 'b2@example.com' }))).code).toBe(
      'SUPPORT_CHECK_NOT_ENOUGH',
    );
    await t.support.changeEmail(ADMIN, t.staff.id, { check: 'id_document', email: 'b2@example.com' });
    expect(t.accounts.users.get(t.staff.id)!.email).toBe('b2@example.com');
  });
});

describe('Send a link again (13.3)', () => {
  it('a reset link to the confirmed email', async () => {
    const t = setup();
    await t.support.resendLink(ADMIN, t.customer.id, { check: 'whatsapp', link: 'reset_password' });
    expect(t.accounts.outbox.map((e) => e.type)).toEqual(['PasswordResetRequested']);
    expect(t.accounts.audits[0]).toMatchObject({ action: 'account.reset_link_sent', details: { check: 'whatsapp' } });
  });

  it('no reset link to an unconfirmed email; no confirmation link to a confirmed one', async () => {
    const t = setup();
    t.memberships.set(t.staff.id, { orgId: '0193b6f2-7c1e-7000-8000-0000000000aa', role: 'operator' });
    expect((await rejection(t.support.resendLink(ADMIN, t.staff.id, { check: 'owner_confirmed', link: 'reset_password' }))).code).toBe(
      'EMAIL_NOT_CONFIRMED',
    );
    expect((await rejection(t.support.resendLink(ADMIN, t.customer.id, { check: 'whatsapp', link: 'confirm_email' }))).code).toBe(
      'EMAIL_ALREADY_CONFIRMED',
    );
  });

  it('a confirmation link to the email waiting for it', async () => {
    const t = setup();
    t.memberships.set(t.staff.id, { orgId: '0193b6f2-7c1e-7000-8000-0000000000aa', role: 'operator' });
    await t.support.resendLink(ADMIN, t.staff.id, { check: 'owner_confirmed', link: 'confirm_email' });
    expect(t.accounts.outbox.map((e) => e.type)).toEqual(['EmailConfirmationRequested']);
    expect(t.accounts.audits[0]).toMatchObject({ action: 'account.confirmation_resent', details: { check: 'owner_confirmed' } });
  });

  it('keeps to the reset link send limits', async () => {
    const t = setup();
    await t.support.resendLink(ADMIN, t.customer.id, { check: 'whatsapp', link: 'reset_password' });
    await t.sendLink.execute({ eventId: 'r1', userId: t.customer.id, purpose: 'reset_password' });
    expect((await rejection(t.support.resendLink(ADMIN, t.customer.id, { check: 'whatsapp', link: 'reset_password' }))).code).toBe(
      'EMAIL_RESEND_TOO_SOON',
    );
  });
});

describe('Delete an account (13.3)', () => {
  it('same blockers as deleting it yourself, no password', async () => {
    const t = setup();
    t.checks.blockers.set(t.customer.id, 'ongoing_service');
    const blocked = await rejection(t.support.delete(ADMIN, t.customer.id, { check: 'phone_call' }));
    expect(blocked).toEqual({ code: 'ACCOUNT_DELETION_BLOCKED', details: { reason: 'ongoing_service' } });

    t.checks.blockers.clear();
    await t.support.delete(ADMIN, t.customer.id, { check: 'phone_call' });
    expect(t.accounts.deleted.has(t.customer.id)).toBe(true);
    expect(t.accounts.outbox.map((e) => e.type)).toEqual(['UserDeleted']);
    expect(t.accounts.audits).toEqual([
      { adminId: ADMIN, action: 'account.deleted', targetType: 'user', targetId: t.customer.id, details: { check: 'phone_call' }, at: T0 },
    ]);
    await expect(t.support.get(t.customer.id)).rejects.toThrow(NotFoundError);
  });
});

describe('Warn and ban a customer (13.3, GAP-19)', () => {
  it('a warning is kept, shown on the account page, told to the customer and logged with its reason only', async () => {
    const t = setup();
    const view = await t.support.warn(ADMIN, t.customer.id, { reason: 'no_shows', note: 'Two no-shows this month' });
    expect(view.warnings).toEqual([{ id: expect.any(String), reason: 'no_shows', note: 'Two no-shows this month', at: T0.toISOString() }]);
    expect(t.accounts.outbox.map((e) => e.type)).toEqual(['CustomerWarned']);
    expect(t.accounts.audits).toEqual([
      { adminId: ADMIN, action: 'account.warned', targetType: 'user', targetId: t.customer.id, details: { reason: 'no_shows', warningId: view.warnings[0]!.id }, at: T0 },
    ]);
  });

  it('a ban shows on the account; unban lifts it; both logged', async () => {
    const t = setup();
    const banned = await t.support.ban(ADMIN, t.customer.id, { reason: 'abusive_behaviour', note: null });
    expect(banned.ban).toEqual({ reason: 'abusive_behaviour', note: null, at: T0.toISOString() });
    expect(t.accounts.users.get(t.customer.id)!.ban).toEqual({ reason: 'abusive_behaviour', note: null, at: T0 });
    expect((await rejection(t.support.ban(ADMIN, t.customer.id, { reason: 'other', note: null }))).code).toBe('ALREADY_BANNED');
    const lifted = await t.support.unban(ADMIN, t.customer.id);
    expect(lifted.ban).toBeNull();
    expect(t.accounts.outbox.map((e) => e.type)).toEqual(['CustomerBanned', 'CustomerUnbanned']);
    expect(t.accounts.audits.map((a) => [a.action, a.details])).toEqual([
      ['account.banned', { reason: 'abusive_behaviour' }],
      ['account.unbanned', {}],
    ]);
  });

  it('a ban or unban over a ban state that changed after it was read loses with a conflict and writes nothing (security review)', async () => {
    const t = setup();
    const read = t.accounts.findById.bind(t.accounts);
    let meanwhile: (() => void) | null = null;
    t.accounts.findById = async (id: string) => {
      const user = await read(id);
      meanwhile?.();
      meanwhile = null;
      return user;
    };
    const setBan = (ban: { reason: 'other'; note: null; at: Date } | null) => () => t.accounts.users.set(t.customer.id, { ...t.accounts.users.get(t.customer.id)!, ban });

    // Read while not banned; another admin banned meanwhile.
    meanwhile = setBan({ reason: 'other', note: null, at: T0 });
    await expect(t.support.ban(ADMIN, t.customer.id, { reason: 'abusive_behaviour', note: null })).rejects.toBeInstanceOf(ConflictError);
    expect(t.accounts.users.get(t.customer.id)!.ban).toEqual({ reason: 'other', note: null, at: T0 });

    // Read the T0 ban; meanwhile lifted and banned again later.
    meanwhile = setBan({ reason: 'other', note: null, at: new Date(T0.getTime() + 60_000) });
    await expect(t.support.unban(ADMIN, t.customer.id)).rejects.toBeInstanceOf(ConflictError);
    expect(t.accounts.users.get(t.customer.id)!.ban).not.toBeNull();

    expect(t.accounts.outbox).toEqual([]);
    expect(t.accounts.audits).toEqual([]);
  });

  it('staff accounts are neither warned nor banned', async () => {
    const t = setup();
    expect((await rejection(t.support.ban(ADMIN, t.staff.id, { reason: 'other', note: null }))).code).toBe('NOT_A_CUSTOMER');
    expect((await rejection(t.support.warn(ADMIN, t.staff.id, { reason: 'other', note: null }))).code).toBe('NOT_A_CUSTOMER');
  });
});

describe('Reveal a contact (SA-05)', () => {
  it('shows one field in full and logs who, which field and why, never the value', async () => {
    const t = setup();
    expect(await t.support.reveal(ADMIN, t.customer.id, { field: 'phone', reason: 'support_request' })).toEqual({
      field: 'phone',
      value: t.customer.props().phone,
      pendingEmail: null,
    });
    expect(t.auditLog.entries).toEqual([
      { adminId: ADMIN, action: 'account.contact_revealed', targetType: 'user', targetId: t.customer.id, details: { field: 'phone', reason: 'support_request' }, at: T0 },
    ]);
    expect(JSON.stringify(t.auditLog.entries)).not.toContain('7890');
  });

  it('the email comes with the one waiting to be confirmed; each field is its own entry', async () => {
    const t = setup();
    t.customer.changeEmail('siti.new@example.com', T0);
    t.accounts.add(t.customer);
    await t.support.reveal(ADMIN, t.customer.id, { field: 'phone', reason: 'report' });
    const shown = await t.support.reveal(ADMIN, t.customer.id, { field: 'email', reason: 'legal_request' });
    expect(shown.field).toBe('email');
    expect([shown.value, shown.pendingEmail]).toEqual(['siti@example.com', 'siti.new@example.com']);
    expect(t.auditLog.entries.map((e) => e.details)).toEqual([
      { field: 'phone', reason: 'report' },
      { field: 'email', reason: 'legal_request' },
    ]);
  });

  it('a pending email is not shown with the phone', async () => {
    const t = setup();
    t.customer.changeEmail('siti.new@example.com', T0);
    t.accounts.add(t.customer);
    expect((await t.support.reveal(ADMIN, t.customer.id, { field: 'phone', reason: 'other' })).pendingEmail).toBeNull();
  });

  it('never for a Sernus admin or a deleted account, and nothing is logged', async () => {
    const t = setup();
    t.accounts.add(User.createAdmin({ id: ADMIN, email: 'siti.admin@sernus.id', name: 'Siti Admin', passwordHash: 'h', now: T0 }));
    await expect(t.support.reveal(ADMIN, ADMIN, { field: 'email', reason: 'other' })).rejects.toThrow(NotFoundError);
    await expect(t.support.reveal(ADMIN, '0193b6f2-7c1e-7000-8000-00000000ffff', { field: 'phone', reason: 'other' })).rejects.toThrow(NotFoundError);
    expect(t.auditLog.entries).toEqual([]);
  });
});
