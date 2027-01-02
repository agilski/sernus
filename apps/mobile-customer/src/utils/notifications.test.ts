import { notificationTarget, notificationTime, pushTarget } from './notifications';

const ZONE = 'Asia/Jakarta';
// Sat 14 Nov 2026, 10:30 in Jakarta.
const now = new Date('2026-11-14T03:30:00.000Z');
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const MIN = 60_000;
const ID = '0190a000-0000-7000-8000-0000000000d1';

describe('notificationTime', () => {
  it('says just now under a minute, then minutes', () => {
    expect(notificationTime(ago(30_000), now, ZONE)).toEqual({ kind: 'justNow' });
    expect(notificationTime(ago(2 * MIN), now, ZONE)).toEqual({ kind: 'minutes', count: 2 });
    expect(notificationTime(ago(59 * MIN), now, ZONE)).toEqual({ kind: 'minutes', count: 59 });
  });

  it('says hours earlier today', () => {
    expect(notificationTime(ago(2 * 60 * MIN), now, ZONE)).toEqual({ kind: 'hours', count: 2 });
  });

  it('says yesterday for the local day before, then the date', () => {
    expect(notificationTime('2026-11-13T15:00:00.000Z', now, ZONE)).toEqual({ kind: 'yesterday' }); // 22:00 on the 13th
    expect(notificationTime('2026-11-12T03:00:00.000Z', now, ZONE)).toEqual({ kind: 'date' });
  });

  it('just after midnight: minutes for the last hour, yesterday before that', () => {
    const early = new Date('2026-11-13T18:00:00.000Z'); // 01:00 on the 14th
    expect(notificationTime('2026-11-13T16:30:00.000Z', early, ZONE)).toEqual({ kind: 'yesterday' }); // 23:30 the day before
    expect(notificationTime('2026-11-13T17:30:00.000Z', early, ZONE)).toEqual({ kind: 'minutes', count: 30 });
  });
});

describe('notificationTarget', () => {
  it('opens the booking, or the chat', () => {
    expect(notificationTarget({ type: 'booking', id: ID }, 'booking')).toEqual({ pathname: '/booking/[id]', params: { id: ID } });
    expect(notificationTarget({ type: 'conversation', id: ID }, 'chat')).toEqual({ pathname: '/chat/[id]', params: { id: ID } });
  });

  it('opens Profile for a Sernus warning or ban on the account', () => {
    expect(notificationTarget({ type: 'account', id: ID }, 'report')).toBe('/profile');
  });

  it('opens a quote’s detail', () => {
    expect(notificationTarget({ type: 'booking', id: ID }, 'quote')).toEqual({ pathname: '/quote/[id]', params: { id: ID } });
  });

  it('sends reviews and reports to Coming soon until those screens are built', () => {
    expect(notificationTarget({ type: 'review', id: ID }, 'review')).toBe('/coming-soon');
    expect(notificationTarget({ type: 'report', id: ID }, 'report')).toBe('/coming-soon');
  });
});

describe('pushTarget', () => {
  const data = { notificationId: '0190a000-0000-7000-8000-0000000000f1', kind: 'update', category: 'chat', linkType: 'conversation', linkId: ID };

  it('reads where a tapped push leads, and which line it is', () => {
    expect(pushTarget(data)).toEqual({ notificationId: data.notificationId, href: { pathname: '/chat/[id]', params: { id: ID } } });
  });

  it('ignores a push it doesn’t understand', () => {
    expect(pushTarget({ hello: 'there' })).toBeNull();
    expect(pushTarget(undefined)).toBeNull();
    expect(pushTarget({ ...data, linkId: 'not-an-id' })).toBeNull();
  });
});
