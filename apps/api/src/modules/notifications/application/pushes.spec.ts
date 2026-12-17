import { beforeEach, describe, expect, it } from 'vitest';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { FakeNotificationFacts, FakePushAudience, FakePushMetrics, FakePushSender, InMemoryNotifications, InMemoryPushQueue } from '../../../../test/fakes/notifications.fakes.js';
import type { NotificationType, Planned } from '../domain/notification-rules.js';
import type { NotificationRow } from './ports/notification.ports.js';
import { Pushes } from './pushes.js';

const ORG = '0190a000-0000-7000-8000-0000000000c1';
const OTHER_ORG = '0190a000-0000-7000-8000-0000000000c2';
const BOOKING = '0190a000-0000-7000-8000-0000000000b1';
const CUSTOMER = '0190a000-0000-7000-8000-0000000000d1';
const OPERATOR = '0190a000-0000-7000-8000-0000000000e1';
const OWNER = '0190a000-0000-7000-8000-0000000000f0';
const ADMIN = '0190a000-0000-7000-8000-0000000000f1';
const wib = (hhmm: string, day = '2026-12-17') => new Date(`${day}T${hhmm}:00+07:00`);

let n = 0;
const nextId = () => `0190a000-0000-7000-8000-${String(++n).padStart(12, '0')}`;

describe('Pushes (roadmap 10.2)', () => {
  let store: InMemoryNotifications;
  let queue: InMemoryPushQueue;
  let audience: FakePushAudience;
  let sender: FakePushSender;
  let metrics: FakePushMetrics;
  let clock: FakeClock;
  let pushes: Pushes;

  beforeEach(() => {
    store = new InMemoryNotifications();
    queue = new InMemoryPushQueue();
    audience = new FakePushAudience();
    sender = new FakePushSender();
    metrics = new FakePushMetrics();
    clock = new FakeClock(wib('10:00'));
    pushes = new Pushes(store, queue, audience, sender, metrics, new FakeNotificationFacts(), clock);
    audience.devices = [
      { userId: CUSTOMER, sessionId: 's-customer', token: 'tok-customer', staff: false },
      { userId: OPERATOR, sessionId: 's-operator', token: 'tok-operator', staff: true },
      { userId: OWNER, sessionId: 's-owner', token: 'tok-owner', staff: true },
      { userId: ADMIN, sessionId: 's-admin', token: 'tok-admin', staff: true },
    ];
    audience.managers.set(ORG, [OWNER, ADMIN]);
    audience.teams.set(OPERATOR, ORG).set(OWNER, ORG).set(ADMIN, ORG);
  });

  const add = async (o: { to: Planned['recipient']; type: NotificationType; kind?: 'update' | 'action'; category?: Planned['category']; key?: string; actor?: string; collapse?: boolean }, eventId = nextId()): Promise<NotificationRow> => {
    const planned: Planned = {
      recipient: o.to,
      orgId: ORG,
      kind: o.kind ?? 'update',
      type: o.type,
      category: o.category ?? 'booking',
      tone: 'info',
      link: { type: 'booking', id: BOOKING },
      facts: { business: 'AC Teknik Jaya', customer: 'Tara', service: 'AC cleaning', ref: 'SRN-2612-0001', when: '2026-12-20T03:00:00.000Z', allDay: false, timeZone: 'Asia/Jakarta', from: 'Tara' },
      key: o.key ?? null,
      collapse: o.collapse,
      actorUserId: o.actor ?? null,
    };
    const [row] = await store.add([{ id: nextId(), eventId, at: clock.now(), planned }]);
    return row!;
  };
  const customer = { kind: 'user', userId: CUSTOMER } as const;
  const operator = { kind: 'user', userId: OPERATOR } as const;
  const managers = { kind: 'managers', orgId: ORG } as const;
  const tokens = () => sender.sent.map((m) => m.token);

  it('a new line pushes at once to its reader’s device, worded in their language, with ids in the data', async () => {
    const row = await add({ to: customer, type: 'booking_confirmed' });
    await pushes.queue([{ row, nudge: false }], nextId());
    expect(sender.sent).toEqual([
      {
        token: 'tok-customer',
        title: 'Booking confirmed',
        body: expect.stringContaining('SRN-2612-0001'),
        data: { notificationId: row.id, kind: 'update', category: 'booking', linkType: 'booking', linkId: BOOKING },
        high: false,
        channel: 'bookings_quotes',
        tag: row.id,
      },
    ]);
    expect(metrics.counts.get('sent')).toBe(1);
  });

  it('a new booking, a new job and chat go at high priority; chat replaces its earlier push (one tag per conversation)', async () => {
    const chat = await add({ to: customer, type: 'chat_message', category: 'chat', key: 'chat:c1', collapse: true });
    const job = await add({ to: operator, type: 'new_job', kind: 'action', category: 'job', key: 'newjob:x' });
    await pushes.queue([{ row: chat, nudge: false }, { row: job, nudge: false }], nextId());
    expect(sender.sent.map((m) => [m.token, m.high, m.tag, m.channel])).toEqual([
      ['tok-customer', true, 'chat:c1', 'chat'],
      ['tok-operator', true, 'newjob:x', 'bookings_quotes'],
    ]);
  });

  it('the office’s updates on jobs they aren’t on stay in-app', async () => {
    const row = await add({ to: managers, type: 'team_job_started', category: 'job' });
    await pushes.queue([{ row, nudge: false }], nextId());
    expect(queue.jobs).toEqual([]);
    expect(sender.sent).toEqual([]);
  });

  it('a shared item reaches the Owner and every Admin, but not the one who caused it', async () => {
    const row = await add({ to: managers, type: 'booking_cancelled_by_customer', actor: ADMIN });
    await pushes.queue([{ row, nudge: false }], nextId());
    expect(tokens()).toEqual(['tok-owner']);
  });

  it('no push to a device whose app is connected; the person’s other devices still get it', async () => {
    audience.devices.push({ userId: CUSTOMER, sessionId: 's-customer-2', token: 'tok-customer-2', staff: false });
    audience.online.add('s-customer');
    await pushes.queue([{ row: await add({ to: customer, type: 'booking_confirmed' }), nudge: false }], nextId());
    expect(tokens()).toEqual(['tok-customer-2']);
  });

  it('a channel switched off stops its pushes, but Needs action always pushes', async () => {
    await store.setPreferences(CUSTOMER, { bookings_quotes: false });
    await store.setPreferences(OWNER, { bookings_quotes: false });
    const update = await add({ to: customer, type: 'booking_confirmed' });
    const item = await add({ to: managers, type: 'booking_to_accept', kind: 'action', key: `accept:${BOOKING}` });
    await pushes.queue([{ row: update, nudge: false }, { row: item, nudge: false }], nextId());
    expect(tokens()).toEqual(['tok-owner', 'tok-admin']);
  });

  it('a staff member’s own line doesn’t follow them to another business', async () => {
    audience.teams.set(OPERATOR, OTHER_ORG);
    await pushes.queue([{ row: await add({ to: operator, type: 'job_cancelled', category: 'job' }), nudge: false }], nextId());
    expect(sender.sent).toEqual([]);
  });

  it('from 19:00 a push waits for 06:00, then goes only if the line is still unread or open', async () => {
    clock.set(wib('20:00'));
    const unread = await add({ to: customer, type: 'booking_confirmed' });
    const read = await add({ to: operator, type: 'job_rescheduled', category: 'job' });
    const done = await add({ to: managers, type: 'proof_to_confirm', kind: 'action', category: 'payment', key: 'payment:p1' });
    await pushes.queue([unread, read, done].map((row) => ({ row, nudge: false })), nextId());
    expect(sender.sent).toEqual([]);
    expect(queue.jobs.map((j) => j.dueAt)).toEqual([wib('06:00', '2026-12-18'), wib('06:00', '2026-12-18'), wib('06:00', '2026-12-18')]);

    await store.markRead({ userId: OPERATOR, orgId: ORG, manager: false }, [read.id], wib('21:00'));
    await store.resolve(['payment:p1'], wib('22:00'));
    clock.set(wib('05:59', '2026-12-18'));
    expect(await pushes.deliver()).toBe(0);
    clock.set(wib('06:00', '2026-12-18'));
    expect(await pushes.deliver()).toBe(1);
    expect(tokens()).toEqual(['tok-customer']);
  });

  it('a new booking goes out at night; a held chat line pushes once in the morning, however many messages came', async () => {
    clock.set(wib('23:00'));
    const booking = await add({ to: managers, type: 'booking_to_accept', kind: 'action', key: `accept:${BOOKING}` });
    await pushes.queue([{ row: booking, nudge: false }], nextId());
    expect(tokens()).toEqual(['tok-owner', 'tok-admin']);

    sender.sent = [];
    for (let i = 0; i < 3; i++) {
      const chat = await add({ to: customer, type: 'chat_message', category: 'chat', key: 'chat:c1', collapse: true });
      await pushes.queue([{ row: chat, nudge: false }], nextId());
    }
    clock.set(wib('06:00', '2026-12-18'));
    await pushes.deliver();
    expect(tokens()).toEqual(['tok-customer']);
  });

  it('a reminder pushes the open item again (held at night like any reminder)', async () => {
    const item = await add({ to: managers, type: 'booking_to_accept', kind: 'action', key: `accept:${BOOKING}` });
    await pushes.queue([{ row: item, nudge: false }], nextId());
    await pushes.queue([{ row: item, nudge: true }], nextId());
    expect(tokens()).toEqual(['tok-owner', 'tok-admin', 'tok-owner', 'tok-admin']);
    clock.set(wib('21:00'));
    await pushes.queue([{ row: item, nudge: true }], nextId());
    expect(sender.sent).toHaveLength(4);
  });

  it('the same event never pushes twice, and a taken push is not sent by another run', async () => {
    const row = await add({ to: customer, type: 'booking_confirmed' });
    const eventId = nextId();
    await pushes.queue([{ row, nudge: false }], eventId);
    await pushes.queue([{ row, nudge: false }], eventId);
    expect(await pushes.deliver()).toBe(0);
    expect(tokens()).toEqual(['tok-customer']);
  });

  it('tokens FCM refuses are forgotten; failures are counted', async () => {
    sender.outcomes.set('tok-owner', 'invalid_token').set('tok-admin', 'failed');
    await pushes.queue([{ row: await add({ to: managers, type: 'booking_to_accept', kind: 'action', key: `accept:${BOOKING}` }), nudge: false }], nextId());
    expect(audience.forgotten).toEqual(['tok-owner']);
    expect(Object.fromEntries(metrics.counts)).toEqual({ invalid_token: 1, failed: 1 });
  });

  it('a push left waiting more than 12 hours is dropped', async () => {
    clock.set(wib('20:00'));
    await pushes.queue([{ row: await add({ to: customer, type: 'booking_confirmed' }), nudge: false }], nextId());
    clock.set(wib('18:01', '2026-12-18'));
    expect(await pushes.deliver()).toBe(0);
    expect(sender.sent).toEqual([]);
  });
});
