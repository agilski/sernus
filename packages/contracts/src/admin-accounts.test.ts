import { describe, expect, it } from 'vitest';
import { AdminAccountQuery, AdminAccountView, AdminChangeEmailRequest, AdminResendLinkRequest, AdminSupportRequest, maskEmail, maskPhone, supportCheckAllowed } from './admin-accounts.js';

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

  it('Owner confirmed is for staff only; a staff email change needs the Owner or an ID document', () => {
    expect(supportCheckAllowed('owner_confirmed', 'customer', 'unlock')).toBe(false);
    expect(supportCheckAllowed('owner_confirmed', 'staff', 'unlock')).toBe(true);
    expect(supportCheckAllowed('phone_call', 'staff', 'change_email')).toBe(false);
    expect(supportCheckAllowed('whatsapp', 'staff', 'change_email')).toBe(false);
    expect(supportCheckAllowed('owner_confirmed', 'staff', 'change_email')).toBe(true);
    expect(supportCheckAllowed('id_document', 'staff', 'change_email')).toBe(true);
    expect(supportCheckAllowed('phone_call', 'customer', 'change_email')).toBe(true);
    expect(supportCheckAllowed('other', 'customer', 'delete')).toBe(true);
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
    };
    expect(AdminAccountView.parse(view)).toEqual(view);
  });
});
