import { beforeEach, describe, expect, it } from 'vitest';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { FakeNotificationFacts, InMemoryNotifications, InMemoryPushQueue } from '../../../../test/fakes/notifications.fakes.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import type { Planned } from '../domain/notification-rules.js';
import { NotificationsUseCase, PurgeNotificationsUseCase } from './notifications.js';

const ORG = '0190a000-0000-7000-8000-0000000000c1';
const CUSTOMER = '0190a000-0000-7000-8000-0000000000d1';
const ADMIN = '0190a000-0000-7000-8000-0000000000f1';
const OTHER_ADMIN = '0190a000-0000-7000-8000-0000000000f2';
const OPERATOR = '0190a000-0000-7000-8000-0000000000e1';
const BOOKING = '0190a000-0000-7000-8000-0000000000b1';
const T0 = new Date('2026-12-17T03:00:00.000Z');
const minutes = (m: number) => new Date(T0.getTime() + m * 60_000);

const facts = { ref: 'SRN-2612-0001', service: 'AC cleaning', business: 'AC Teknik Jaya', customer: 'Tara', when: '2026-12-20T03:00:00.000Z', allDay: false, timeZone: 'Asia/Jakarta', amount: 250_000 };
const line = (over: Partial<Planned> & Pick<Planned, 'recipient' | 'type'>): Planned => ({
  orgId: ORG,
  kind: 'update',
  category: 'booking',
  tone: 'info',
  link: { type: 'booking', id: BOOKING },
  facts,
  key: null,
  ...over,
});
const managers = { kind: 'managers', orgId: ORG } as const;
const user = (userId: string) => ({ kind: 'user', userId }) as const;
let seq = 0;
const id = () => `0190a000-0000-7000-8000-${String(++seq).padStart(12, '0')}`;

describe('NotificationsUseCase: lists, bell, dots, read and preferences (roadmap 10.1)', () => {
  let store: InMemoryNotifications;
  let clock: FakeClock;
  let uc: NotificationsUseCase;
  const add = async (p: Planned, at: Date) => (await store.add([{ id: id(), eventId: id(), at, planned: p }]))[0]!;
  const admin = { userId: ADMIN, orgId: ORG, role: 'admin' as const };
  const operator = { userId: OPERATOR, orgId: ORG, role: 'operator' as const };

  beforeEach(() => {
    store = new InMemoryNotifications();
    clock = new FakeClock(minutes(100));
    uc = new NotificationsUseCase(store, new FakeNotificationFacts(), clock);
  });

  it('the customer’s list is one list, newest first, worded in their language, paged by cursor', async () => {
    const a = await add(line({ recipient: user(CUSTOMER), type: 'booking_confirmed', tone: 'done' }), minutes(1));
    const b = await add(line({ recipient: user(CUSTOMER), type: 'invoice_ready', category: 'payment', tone: 'action' }), minutes(2));
    await add(line({ recipient: user(OPERATOR), type: 'job_cancelled' }), minutes(3));
    const page = await uc.customerPage(CUSTOMER, {}, 1);
    expect(page.items.map((i) => i.id)).toEqual([b.id]);
    expect(page.items[0]).toMatchObject({ kind: 'update', category: 'payment', tone: 'action', title: 'Invoice ready', body: 'Pay Rp\u00a0250.000 to AC Teknik Jaya.', readAt: null, resolvedAt: null, link: { type: 'booking', id: BOOKING } });
    expect(page.nextCursor).not.toBeNull();
    const next = await uc.customerPage(CUSTOMER, { cursor: page.nextCursor! }, 1);
    expect(next.items.map((i) => i.id)).toEqual([a.id]);
    expect(next.nextCursor).toBeNull();
    await expect(uc.customerPage(CUSTOMER, { cursor: 'not-a-cursor' })).rejects.toThrow(RuleViolationError);
  });

  it('provider: open Needs action first (shared by the Owner and Admins), then Updates; resolved items leave Needs action', async () => {
    const accept = await add(line({ recipient: managers, type: 'booking_to_accept', kind: 'action', tone: 'action', key: `accept:${BOOKING}` }), minutes(1));
    const late = await add(line({ recipient: managers, type: 'running_late', kind: 'action', tone: 'action', category: 'job', key: `late:${BOOKING}`, facts: { ...facts, operator: 'Agus' } }), minutes(2));
    const joined = await add(line({ recipient: managers, type: 'member_joined', category: 'team', facts: { name: 'Agus', role: 'operator' }, actorUserId: OPERATOR }), minutes(3));
    const mine = await add(line({ recipient: managers, type: 'team_job_finished', category: 'job', actorUserId: ADMIN, facts: { ...facts, operator: 'Dewi' } }), minutes(4));
    await add(line({ recipient: user(OPERATOR), type: 'new_job', kind: 'action', category: 'job', key: `newjob:${BOOKING}:${OPERATOR}` }), minutes(5));

    const page = await uc.providerPage(admin, {});
    expect(page.needsAction.map((i) => i.id)).toEqual([accept.id, late.id]);
    expect(page.needsAction[1]!.title).toBe('Agus is running late');
    // Dewi doesn't hear about the job she finished herself; another Admin does.
    expect(page.updates.map((i) => i.id)).toEqual([joined.id]);
    expect((await uc.providerPage({ ...admin, userId: OTHER_ADMIN }, {})).updates.map((i) => i.id)).toEqual([mine.id, joined.id]);
    // The operator sees only their own lines.
    expect((await uc.providerPage(operator, {})).needsAction.map((i) => i.title)).toEqual(['New job assigned']);

    await store.resolve([`accept:${BOOKING}`], minutes(6));
    expect((await uc.providerPage(admin, {})).needsAction.map((i) => i.id)).toEqual([late.id]);
    // Needs action comes on the first page only.
    const other = { ...admin, userId: OTHER_ADMIN };
    const first = await uc.providerPage(other, {}, 1);
    expect(first.nextCursor).not.toBeNull();
    const second = await uc.providerPage(other, { cursor: first.nextCursor! }, 1);
    expect(second).toMatchObject({ needsAction: [], updates: [{ id: joined.id }] });
  });

  it('a member’s own lines stay with the business they came from (someone who moves to another business doesn’t take them along)', async () => {
    const OTHER_ORG = '0190a000-0000-7000-8000-0000000000c2';
    await add(line({ recipient: user(OPERATOR), orgId: ORG, type: 'job_unassigned', category: 'team' }), minutes(1));
    expect((await uc.providerPage(operator, {})).updates.map((u) => u.title)).toEqual(['Job moved to someone else']);
    const elsewhere = { ...operator, orgId: OTHER_ORG };
    expect((await uc.providerPage(elsewhere, {})).updates).toEqual([]);
    expect((await uc.summary({ kind: 'staff', member: elsewhere })).bellCount).toBe(0);
  });

  it('bell: open Needs action + unread Updates for staff, unread for customers; read is per person', async () => {
    const u1 = await add(line({ recipient: managers, type: 'payment_received', category: 'payment' }), minutes(1));
    await add(line({ recipient: managers, type: 'member_joined', category: 'team', facts: { name: 'Agus', role: 'operator' } }), minutes(2));
    const action = await add(line({ recipient: managers, type: 'proof_to_confirm', kind: 'action', category: 'payment', key: 'payment:x' }), minutes(3));
    expect((await uc.summary({ kind: 'staff', member: admin })).bellCount).toBe(3);
    await uc.markRead({ kind: 'staff', member: admin }, { ids: [u1.id, action.id] });
    // Reading a Needs action item doesn't clear it from the bell; reading an Update does.
    expect((await uc.summary({ kind: 'staff', member: admin })).bellCount).toBe(2);
    expect((await uc.summary({ kind: 'staff', member: { ...admin, userId: OTHER_ADMIN } })).bellCount).toBe(3);
    await uc.markRead({ kind: 'staff', member: admin }, { all: true });
    expect((await uc.summary({ kind: 'staff', member: admin })).bellCount).toBe(1);
    expect((await uc.providerPage(admin, {})).updates.every((u) => u.readAt !== null)).toBe(true);

    await add(line({ recipient: user(CUSTOMER), type: 'booking_confirmed' }), minutes(4));
    expect((await uc.summary({ kind: 'customer', userId: CUSTOMER })).bellCount).toBe(1);
    // Nobody marks another person's line read.
    await uc.markRead({ kind: 'staff', member: admin }, { all: true });
    expect((await uc.summary({ kind: 'customer', userId: CUSTOMER })).bellCount).toBe(1);
  });

  it('menu dots: a tab lights for a topic newer than its last visit; opening the tab clears it', async () => {
    await add(line({ recipient: managers, type: 'proof_to_confirm', kind: 'action', category: 'payment', key: 'payment:y' }), minutes(1));
    await add(line({ recipient: managers, type: 'member_joined', category: 'team', facts: { name: 'Agus', role: 'operator' } }), minutes(2));
    const staff = { kind: 'staff' as const, member: admin };
    expect((await uc.summary(staff)).dots).toEqual({ bookings: true, jobs: false, quotes: false, chat: false, team: true });
    clock.set(minutes(10));
    await uc.visitTab(staff, 'team');
    expect((await uc.summary(staff)).dots.team).toBe(false);
    await add(line({ recipient: managers, type: 'member_joined', category: 'team', facts: { name: 'Rina', role: 'admin' } }), minutes(11));
    expect((await uc.summary(staff)).dots.team).toBe(true);
    // Customers have their own tabs.
    await add(line({ recipient: user(CUSTOMER), type: 'chat_message', category: 'chat', facts: { from: 'AC Teknik Jaya' } }), minutes(3));
    expect((await uc.summary({ kind: 'customer', userId: CUSTOMER })).dots).toEqual({ bookings: false, chat: true });
    await expect(uc.visitTab({ kind: 'customer', userId: CUSTOMER }, 'team')).rejects.toThrow(RuleViolationError);
  });

  it('preferences: defaults with news off; a change names only what changed', async () => {
    expect(await uc.preferences(CUSTOMER)).toEqual({ channels: { bookings_quotes: true, payments: true, chat: true, team: true, news: false } });
    expect(await uc.setPreferences(CUSTOMER, { channels: { chat: false, news: true } })).toEqual({ channels: { bookings_quotes: true, payments: true, chat: false, team: true, news: true } });
    expect((await uc.setPreferences(CUSTOMER, { channels: { chat: true } })).channels).toMatchObject({ chat: true, news: true });
  });

  it('retention: updates and resolved items older than 90 days go; open Needs action stays', async () => {
    const old = new Date(T0.getTime() - 91 * 86_400_000);
    await add(line({ recipient: user(CUSTOMER), type: 'booking_confirmed' }), old);
    await add(line({ recipient: managers, type: 'booking_to_accept', kind: 'action', key: 'accept:old' }), old);
    await add(line({ recipient: user(CUSTOMER), type: 'booking_confirmed' }), minutes(1));
    expect(await new PurgeNotificationsUseCase(store, new InMemoryPushQueue(), new FakeClock(T0)).execute()).toBe(1);
    expect(store.rows.map((r) => r.type)).toEqual(['booking_to_accept', 'booking_confirmed']);
  });

  it('retention: pushes are kept 7 days (10.2)', async () => {
    const pushes = new InMemoryPushQueue();
    const day = 86_400_000;
    await pushes.enqueue([{ id: 'p-old', notificationId: 'n1', eventId: 'e1', dueAt: T0 }], new Date(T0.getTime() - 8 * day));
    await pushes.enqueue([{ id: 'p-new', notificationId: 'n2', eventId: 'e2', dueAt: T0 }], new Date(T0.getTime() - 6 * day));
    await new PurgeNotificationsUseCase(store, pushes, new FakeClock(T0)).execute();
    expect(pushes.jobs.map((j) => j.id)).toEqual(['p-new']);
  });
});
