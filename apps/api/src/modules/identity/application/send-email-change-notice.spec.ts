import { aUser } from '../../../../test/builders/user.builder.js';
import { FakeClock, FakeEmailSender, InMemoryEmailChangeNotices, InMemoryUserAccounts } from '../../../../test/fakes/identity.fakes.js';
import { SendEmailChangeNoticeUseCase } from './send-email-change-notice.use-case.js';

const T0 = new Date('2026-12-10T03:00:00.000Z');

const setup = () => {
  const accounts = new InMemoryUserAccounts();
  const notices = new InMemoryEmailChangeNotices(accounts);
  const emails = new FakeEmailSender();
  const clock = new FakeClock(T0);
  const user = aUser().verified().withEmail('new@example.com').withLocale('en').build();
  accounts.add(user);
  accounts.notices.set('n1', { id: 'n1', userId: user.id, oldEmail: 'old@example.com', createdAt: T0, sentAt: null });
  return { accounts, emails, user, send: new SendEmailChangeNoticeUseCase(accounts, notices, emails, clock) };
};

describe('Notice to the old email after Sernus moved it (13.3)', () => {
  it('goes to the old address once, which is then forgotten', async () => {
    const t = setup();
    expect(await t.send.execute('n1')).toBe('sent');
    expect(t.emails.notices).toEqual([{ userId: t.user.id, to: 'old@example.com', name: 'Siti Rahma', locale: 'en', kind: 'customer' }]);
    expect(t.accounts.notices.get('n1')).toMatchObject({ oldEmail: null, sentAt: T0 });
    expect(await t.send.execute('n1')).toBe('skipped');
    expect(t.emails.notices).toHaveLength(1);
  });

  it('a refused send keeps the address for the retry', async () => {
    const t = setup();
    t.emails.failNext = true;
    await expect(t.send.execute('n1')).rejects.toThrow('provider refused');
    expect(t.accounts.notices.get('n1')).toMatchObject({ oldEmail: 'old@example.com', sentAt: null });
  });

  it('skips a notice deleted with its account', async () => {
    const t = setup();
    t.accounts.notices.clear();
    expect(await t.send.execute('n1')).toBe('skipped');
  });
});
