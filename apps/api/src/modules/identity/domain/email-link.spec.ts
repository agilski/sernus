import { UnauthorizedError } from '../../../shared/domain/errors.js';
import { EmailLink } from './email-link.js';

const NOW = new Date('2026-12-10T03:00:00.000Z');
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

const issue = (purpose: 'confirm_email' | 'reset_password', id = 'link-1') =>
  EmailLink.issue({ id, userId: 'user-1', purpose, email: 'siti@example.com', tokenHash: 'hash', eventId: 'event-1', now: NOW });

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof UnauthorizedError) return error.code;
    throw error;
  }
  return undefined;
};

describe('EmailLink (roadmap 1.4)', () => {
  it('a reset link works for 30 minutes (CA-11)', () => {
    const link = issue('reset_password');
    expect(link.props().expiresAt).toEqual(minutes(30));
    expect(codeOf(() => link.use(minutes(29), 'link-1'))).toBeUndefined();
    expect(codeOf(() => issue('reset_password').use(minutes(30), 'link-1'))).toBe('EMAIL_LINK_EXPIRED');
  });

  it('a confirmation link works for 7 days', () => {
    const link = issue('confirm_email');
    expect(link.props().expiresAt).toEqual(minutes(7 * 24 * 60));
  });

  it('works once (CA-12)', () => {
    const link = issue('reset_password');
    link.use(minutes(1), 'link-1');
    expect(link.props().usedAt).toEqual(minutes(1));
    expect(codeOf(() => link.use(minutes(2), 'link-1'))).toBe('EMAIL_LINK_EXPIRED');
  });

  it('can be checked without being used up; a used, late or replaced link fails the check', () => {
    const link = issue('reset_password');
    expect(codeOf(() => link.checkUsable(minutes(1), 'link-1'))).toBeUndefined();
    expect(link.props().usedAt).toBeNull();
    expect(codeOf(() => link.checkUsable(minutes(30), 'link-1'))).toBe('EMAIL_LINK_EXPIRED');
    expect(codeOf(() => link.checkUsable(minutes(1), 'link-2'))).toBe('EMAIL_LINK_EXPIRED');
    link.use(minutes(2), 'link-1');
    expect(codeOf(() => link.checkUsable(minutes(3), 'link-1'))).toBe('EMAIL_LINK_EXPIRED');
  });

  it('only the newest link of its kind works: asking again replaces the earlier one', () => {
    expect(codeOf(() => issue('reset_password', 'link-1').use(minutes(1), 'link-2'))).toBe('EMAIL_LINK_EXPIRED');
  });

  it('remembers when its email went out', () => {
    const link = issue('confirm_email');
    expect(link.props().sentAt).toBeNull();
    link.markSent(minutes(1));
    expect(link.props().sentAt).toEqual(minutes(1));
  });
});
