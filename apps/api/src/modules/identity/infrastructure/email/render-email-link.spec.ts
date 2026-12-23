import type { EmailLinkMessage } from '../../application/ports/email-sender.port.js';
import { renderEmailChangeNotice, renderEmailLink } from './render-email-link.js';

const base: EmailLinkMessage = {
  userId: 'user-1',
  to: 'siti@example.com',
  name: 'Siti',
  locale: 'en',
  kind: 'customer',
  purpose: 'reset_password',
  token: 'tok_abc-123',
  expiresAt: new Date('2026-12-10T03:30:00.000Z'),
};

describe('renderEmailLink', () => {
  it('a reset email links to the customer web page with the token after #, so no server ever logs it', () => {
    const email = renderEmailLink(base, 'https://sernus.id');
    expect(email.subject).toBe('Reset your Sernus password');
    expect(email.text).toContain('https://sernus.id/reset-password#token=tok_abc-123');
    expect(email.text).toContain('Hi Siti');
    expect(email.text).toContain('30 minutes');
  });

  it('a reset email for a Sernus admin opens the admin web', () => {
    const email = renderEmailLink({ ...base, kind: 'admin', purpose: 'reset_password' }, 'https://sernus.id');
    expect(email.text).toContain('https://sernus.id/admin/reset-password#token=tok_abc-123');
  });

  it('a confirmation email for a staff account opens the provider web', () => {
    const email = renderEmailLink({ ...base, kind: 'staff', purpose: 'confirm_email' }, 'https://sernus.id/');
    expect(email.subject).toBe('Confirm your email for Sernus');
    expect(email.text).toContain('https://sernus.id/provider/confirm-email#token=tok_abc-123');
    expect(email.text).toContain('7 days');
  });

  it('falls back to English for a language without translations yet', () => {
    expect(renderEmailLink({ ...base, locale: 'id' }, 'https://sernus.id').subject).toBe('Reset your Sernus password');
  });
});

describe('renderEmailChangeNotice (13.3)', () => {
  it('tells the old address that Sernus support moved the email, with no link', () => {
    const email = renderEmailChangeNotice({ userId: 'user-1', to: 'old@example.com', name: 'Siti', locale: 'en', kind: 'customer' });
    expect(email.subject).toBe('Your Sernus email was changed');
    expect(email.text).toContain('Hi Siti');
    expect(email.text).toContain('Sernus support');
    expect(email.text).not.toContain('http');
  });
});
