import { describe, expect, it } from 'vitest';
import { AdminAccountQuery, AdminAccountView, AdminBanRequest, AdminWarnRequest, AdminChangeEmailRequest, AdminResendLinkRequest, AdminSupportRequest, maskEmail, maskPhone, supportCheckAllowed, AdminRevealRequest, AdminRevealedContact, RevealReason } from './admin-accounts.js';
import { BookingCancellation } from './booking-reads.js';
import { Profile } from './identity.js';

describe('masked contacts (S01 Accounts)', () => {
  it('a phone keeps its first digits and last 4; an email its first letter and domain', () => {
    expect(maskPhone('+6281234567890')).toBe('+6281*****7890');
    expect(maskEmail('tara.wijaya@gmail.com')).toBe('t***@gmail.com');
    expect(maskEmail('a@b.co')).toBe('a***@b.co');
  });
});

describe('account support requests (13.3)', () => {
  it('every action needs how Sernus checked who was asking', () => {
    expect(AdminSupportRequest.parse({ check: 'phone_call' })).toEqual({ check: 'phone_call' });
    expect(AdminSupportRequest.safeParse({}).success).toBe(false);
    expect(AdminSupportRequest.safeParse({ check: 'trust_me' }).success).toBe(false);
    expect(AdminChangeEmailRequest.parse({ check: 'id_document', email: '  Tara@Mail.COM ' })).toEqual({ check: 'id_document', email: 'tara@mail.com' });
    expect(AdminChangeEmailRequest.safeParse({ check: 'id_document', email: 'not-an-email' }).success).toBe(false);
    expect(AdminResendLinkRequest.parse({ check: 'whatsapp', link: 'reset_password' })).toEqual({ check: 'whatsapp', link: 'reset_password' });
    expect(AdminResendLinkRequest.safeParse({ check: 'whatsapp', link: 'magic' }).success).toBe(false);
  });

  it('Owner confirmed is only for an Admin or Operator in a team; a staff email change needs the Owner or an ID document', () => {
    const customer = { kind: 'customer', teamRole: null } as const;
    const operator = { kind: 'staff', teamRole: 'operator' } as const;
    const owner = { kind: 'staff', teamRole: 'owner' } as const;
    const teamless = { kind: 'staff', teamRole: null } as const;
    expect(supportCheckAllowed('owner_confirmed', customer, 'unlock')).toBe(false);
    expect(supportCheckAllowed('owner_confirmed', operator, 'unlock')).toBe(true);
    expect(supportCheckAllowed('owner_confirmed', { kind: 'staff', teamRole: 'admin' }, 'change_email')).toBe(true);
    // An Owner can't vouch for themselves; a staff account with no team has no Owner to ask.
    expect(supportCheckAllowed('owner_confirmed', owner, 'change_email')).toBe(false);
    expect(supportCheckAllowed('owner_confirmed', owner, 'unlock')).toBe(false);
    expect(supportCheckAllowed('owner_confirmed', teamless, 'delete')).toBe(false);
    expect(supportCheckAllowed('id_document', owner, 'change_email')).toBe(true);
    expect(supportCheckAllowed('phone_call', operator, 'change_email')).toBe(false);
    expect(supportCheckAllowed('whatsapp', teamless, 'change_email')).toBe(false);
    expect(supportCheckAllowed('phone_call', customer, 'change_email')).toBe(true);
    expect(supportCheckAllowed('other', customer, 'delete')).toBe(true);
  });

  it('search needs at least 2 characters', () => {
    expect(AdminAccountQuery.parse({ q: ' Tara ' })).toEqual({ q: 'Tara' });
    expect(AdminAccountQuery.safeParse({ q: 'a' }).success).toBe(false);
  });

  it('an account view shows contacts masked only', () => {
    const view = {
      id: '0190a000-0000-7000-8000-0000000000b1',
      kind: 'staff',
      name: 'Tara Wijaya',
      phone: '+6281*****7890',
      email: 't***@gmail.com',
      createdAt: '2026-12-01T00:00:00.000Z',
      emailConfirmed: false,
      pendingEmail: null,
      logInLockedUntil: null,
      team: { orgId: '0190a000-0000-7000-8000-0000000000aa', role: 'admin' },
      deletionBlocker: 'in_team',
      ban: null,
      warnings: [],
    };
    expect(AdminAccountView.parse(view)).toEqual(view);
  });
});

describe('warnings and bans (13.3)', () => {
  it('a reason code and an optional note of up to 500 characters', () => {
    expect(AdminWarnRequest.parse({ reason: 'no_shows' })).toEqual({ reason: 'no_shows', note: null });
    expect(AdminBanRequest.parse({ reason: 'abusive_behaviour', note: '  Repeated threats in chat ' })).toEqual({ reason: 'abusive_behaviour', note: 'Repeated threats in chat' });
    expect(AdminBanRequest.parse({ reason: 'other', note: '   ' }).note).toBeNull();
    expect(AdminWarnRequest.safeParse({ reason: 'rude' }).success).toBe(false);
    expect(AdminWarnRequest.safeParse({ reason: 'other', note: 'x'.repeat(501) }).success).toBe(false);
  });

  it('a banned customer sees the reason and note on their profile; bookings cancelled for it read as their own kind', () => {
    const profile = Profile.parse({
      userId: '0190a000-0000-7000-8000-0000000000b1',
      kind: 'customer',
      name: 'Siti',
      phone: '+6281234567890',
      email: 's@example.com',
      emailConfirmed: true,
      pendingEmail: null,
      locale: 'en',
      ban: { reason: 'paying_outside', note: null, at: '2026-12-23T00:00:00.000Z' },
      warnings: [{ id: '0190a000-0000-7000-8000-0000000000c1', reason: 'no_shows', note: 'Two no-shows in November', at: '2026-12-01T00:00:00.000Z' }],
    });
    expect(profile.ban?.reason).toBe('paying_outside');
    expect(BookingCancellation.parse('customer_banned')).toBe('customer_banned');
  });
});

describe('revealing a contact (S01 Account Detail, SA-05)', () => {
  it('one field at a time, with a reason code and no note', () => {
    expect(AdminRevealRequest.parse({ field: 'phone', reason: 'support_request' })).toEqual({ field: 'phone', reason: 'support_request' });
    expect(AdminRevealRequest.parse({ field: 'email', reason: 'legal_request' }).field).toBe('email');
    expect(AdminRevealRequest.safeParse({ field: 'phone' }).success).toBe(false);
    expect(AdminRevealRequest.safeParse({ field: 'name', reason: 'other' }).success).toBe(false);
    expect(AdminRevealRequest.safeParse({ field: 'phone', reason: 'curious' }).success).toBe(false);
    expect(AdminRevealRequest.safeParse({ field: 'phone', reason: 'other', note: 'x' }).success).toBe(false);
    expect(RevealReason.options).toEqual(['support_request', 'report', 'legal_request', 'other']);
  });

  it('answers with the one field in full; an email comes with the pending one', () => {
    const shown = { field: 'email', value: 'tara.wijaya@gmail.com', pendingEmail: 'tara@new.id' };
    expect(AdminRevealedContact.parse(shown)).toEqual(shown);
    expect(AdminRevealedContact.parse({ field: 'phone', value: '+6281234567890', pendingEmail: null }).value).toBe('+6281234567890');
  });
});
