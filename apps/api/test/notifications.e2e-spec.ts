import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, CustomerBooking, CustomerNotificationPage, NotificationPreferences, NotificationSummary, ProviderBusiness, ProviderNotificationPage } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { NOTIFICATION_STORE, type NotificationStore } from '../src/modules/notifications/application/ports/notification.ports.js';
import { PUSH_QUEUE, PUSH_SENDER, type PushQueue } from '../src/modules/notifications/application/ports/push.ports.js';
import { FakePushSender } from './fakes/notifications.fakes.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. The worker's part (outbox handlers)
// runs in place: `notify` hands the booking's committed events to 'notifications.notify', twice each.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };

describe('In-app notifications (e2e, roadmap 10.1)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sender = new FakePushSender();
  const http = () => request(app.getHttpServer());
  const day = (n: number) => addDays(localDate(new Date(), ZONE), n);
  const at = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).toISOString();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideProvider(PUSH_SENDER)
      .useValue(sender)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  const account = async (kind: 'staff' | 'customer', name: string) => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62819${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    await prisma.user.update({ where: { id: user.id }, data: { name } });
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  const member = async (orgId: string, role: 'admin' | 'operator', name: string) => {
    const who = await account('staff', name);
    const id = newId();
    await prisma.providerMember.create({ data: { id, orgId, userId: who.userId, role, joinedAt: new Date() } });
    return { ...who, memberId: id };
  };

  const post = (path: string, auth: string, body: object = {}) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);

  /** What the worker does: every committed event of this booking, to notifications, twice (at least once). */
  const notify = async (bookingId: string) => {
    const rows = await prisma.outboxEvent.findMany({ where: { payload: { path: ['bookingId'], equals: bookingId } }, orderBy: { id: 'asc' } });
    const handlers = app.get(OutboxHandlers);
    for (const row of [...rows, ...rows]) {
      const fn = handlers.get(row.type, 'notifications.notify');
      if (fn) await fn({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() });
    }
  };

  /** A live AC business (Owner, two Admins, an Operator) and a customer's Pending booking. */
  const booked = async () => {
    const owner = await account('staff', 'Budi');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: 'AC Teknik Jaya', status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    await prisma.workingHours.deleteMany({ where: { orgId } });
    await prisma.workingHours.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ orgId, weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 })) });
    const serviceId = newId();
    await prisma.serviceListing.create({
      data: { id: serviceId, orgId, serviceType: 'standard', title: 'AC cleaning', price: 150_000, durationKind: 'hours', durationHours: 1, maxQuantity: 1, status: 'active', createdAt: now, updatedAt: now },
    });
    const admin = await member(orgId, 'admin', 'Dewi');
    const admin2 = await member(orgId, 'admin', 'Rina');
    const operator = await member(orgId, 'operator', 'Agus');
    const customer = await account('customer', 'Tara');
    const booking = CustomerBooking.parse(
      (await post('/bookings', customer.auth, { services: [{ serviceId }], start: at(day(3), '10:00'), address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(201)).body,
    );
    return { orgId, owner, admin, admin2, operator, customer, id: booking.id, ref: booking.referenceNo };
  };

  const providerPage = async (auth: string) => ProviderNotificationPage.parse((await get('/provider/notifications', auth).expect(200)).body);
  const customerPage = async (auth: string) => CustomerNotificationPage.parse((await get('/notifications', auth).expect(200)).body);
  const providerSummary = async (auth: string) => NotificationSummary.parse((await get('/provider/notifications/summary', auth).expect(200)).body);
  const customerSummary = async (auth: string) => NotificationSummary.parse((await get('/notifications/summary', auth).expect(200)).body);

  it('NT-02/NT-03: a new booking is Needs action for the Owner and Admins; confirming resolves it and tells the customer and operator', async () => {
    const s = await booked();
    await notify(s.id);
    const before = await providerPage(s.admin.auth);
    expect(before.needsAction).toHaveLength(1);
    expect(before.needsAction[0]).toMatchObject({ kind: 'action', category: 'booking', tone: 'action', title: 'New booking to accept', link: { type: 'booking', id: s.id }, resolvedAt: null });
    expect(before.needsAction[0]!.body).toMatch(/^Tara booked AC cleaning for \w{3} \d{1,2} \w{3}, 10:00\.$/);
    expect((await providerPage(s.owner.auth)).needsAction.map((n) => n.id)).toEqual([before.needsAction[0]!.id]);
    // NT-04: the operator sees only their own.
    expect((await providerPage(s.operator.auth)).needsAction).toEqual([]);
    expect(await providerSummary(s.admin.auth)).toMatchObject({ bellCount: 1, dots: { bookings: true, jobs: false, team: false } });
    expect((await customerPage(s.customer.auth)).items).toEqual([]);

    await post(`/provider/bookings/${s.id}/confirm`, s.admin.auth, { version: 0, memberId: s.operator.memberId }).expect(200);
    await notify(s.id);
    // NT-03: all caught up once it's answered.
    expect((await providerPage(s.admin.auth)).needsAction).toEqual([]);
    const tara = await customerPage(s.customer.auth);
    expect(tara.items).toHaveLength(1);
    expect(tara.items[0]).toMatchObject({ kind: 'update', category: 'booking', tone: 'done', title: 'Booking confirmed', readAt: null });
    expect(tara.items[0]!.body).toContain(`AC Teknik Jaya accepted ${s.ref} for`);
    const agus = await providerPage(s.operator.auth);
    expect(agus.needsAction.map((n) => n.title)).toEqual(['New job assigned']);
    expect(agus.needsAction[0]!.body).toContain(`AC cleaning for Tara on`);
    // Redeliveries changed nothing: one line each.
    expect(await prisma.notification.count({ where: { linkId: s.id } })).toBe(3);
  });

  it('NT-01/NT-05: the customer reads, the bell clears; a tab dot clears when the tab opens', async () => {
    const s = await booked();
    await post(`/provider/bookings/${s.id}/confirm`, s.admin.auth, { version: 0, memberId: s.operator.memberId }).expect(200);
    await notify(s.id);
    expect(await customerSummary(s.customer.auth)).toEqual({ bellCount: 1, dots: { bookings: true, chat: false } });
    const seen = NotificationSummary.parse((await post('/notifications/tabs/bookings/seen', s.customer.auth).expect(200)).body);
    expect(seen.dots.bookings).toBe(false);
    expect(errorOf((await post('/notifications/tabs/team/seen', s.customer.auth).expect(422)).body).code).toBe('UNKNOWN_TAB');
    const { items } = await customerPage(s.customer.auth);
    const read = NotificationSummary.parse((await post('/notifications/read', s.customer.auth, { ids: [items[0]!.id] }).expect(200)).body);
    expect(read.bellCount).toBe(0);
    expect((await customerPage(s.customer.auth)).items[0]!.readAt).not.toBeNull();
    await post('/notifications/read', s.customer.auth, {}).expect(400);
  });

  it('shared lines are read per person, and nobody sees a line they caused', async () => {
    const s = await booked();
    await post(`/provider/bookings/${s.id}/confirm`, s.admin.auth, { version: 0, memberId: s.operator.memberId }).expect(200);
    // The customer cancels: an Update for the Owner and Admins, and the operator is told.
    await post(`/bookings/${s.id}/cancel`, s.customer.auth, { version: 1, reason: 'changed_plans' }).expect(200);
    await notify(s.id);
    const dewi = await providerPage(s.admin.auth);
    expect(dewi.updates.map((u) => u.title)).toEqual(['Booking cancelled']);
    expect(dewi.updates[0]!.body).toContain(`Tara cancelled ${s.ref}`);
    expect((await providerPage(s.operator.auth)).updates.map((u) => u.title)).toEqual(['Job cancelled']);
    await post('/provider/notifications/read', s.admin.auth, { all: true }).expect(200);
    expect((await providerSummary(s.admin.auth)).bellCount).toBe(0);
    expect((await providerSummary(s.admin2.auth)).bellCount).toBe(1);
    // The operator's lines are theirs only.
    expect((await providerPage(s.admin.auth)).updates.map((u) => u.title)).not.toContain('Job cancelled');
  });

  it('push channels: defaults with news off, changed one at a time, for customers and staff', async () => {
    const s = await booked();
    expect(NotificationPreferences.parse((await get('/notifications/preferences', s.customer.auth).expect(200)).body).channels).toEqual({
      bookings_quotes: true,
      payments: true,
      chat: true,
      team: true,
      news: false,
    });
    const changed = NotificationPreferences.parse((await http().put('/notifications/preferences').set('authorization', s.operator.auth).send({ channels: { chat: false } }).expect(200)).body);
    expect(changed.channels).toMatchObject({ chat: false, news: false, payments: true });
    await http().put('/notifications/preferences').set('authorization', s.operator.auth).send({ channels: { sms: true } }).expect(400);
  });

  it('each side reaches only its own routes', async () => {
    const s = await booked();
    await get('/provider/notifications', s.customer.auth).expect(403);
    await get('/notifications', s.admin.auth).expect(403);
    expect(errorOf((await get('/notifications?cursor=nope', s.customer.auth).expect(422)).body).code).toBe('INVALID_CURSOR');
    await get('/notifications', '').expect(401);
  });

  it('an Admin on the job doesn’t get the shared line for their own trip; the other Admin does', async () => {
    const s = await booked();
    await prisma.providerMember.update({ where: { id: s.admin.memberId }, data: { takesJobs: true } });
    await post(`/provider/bookings/${s.id}/confirm`, s.admin.auth, { version: 0, memberId: s.admin.memberId }).expect(200);
    await prisma.booking.update({ where: { id: s.id }, data: { scheduledAt: new Date(Date.now() + 2 * 3_600_000 - 60_000), endsAt: new Date(Date.now() + 3 * 3_600_000) } });
    const point = { clientPointId: 'p0', lat: PIN.lat + 0.01, lng: PIN.lng, accuracy: 10, recordedAt: new Date().toISOString() };
    await post(`/provider/jobs/${s.id}/start-trip`, s.admin.auth, { version: 1, point }).expect(200);
    await notify(s.id);
    expect((await providerPage(s.admin.auth)).updates.map((u) => u.title)).not.toContain('Dewi is on the way');
    expect((await providerPage(s.admin2.auth)).updates.map((u) => u.title)).toContain('Dewi is on the way');
    expect((await customerPage(s.customer.auth)).items.map((i) => i.title)).toContain('Dewi is on the way');
    // Close the trip as the worker would once the booking leaves On the way (cancel), so it doesn't stay open.
    await prisma.trackingSession.updateMany({ where: { bookingId: s.id, endedAt: null }, data: { endedAt: new Date(), endedAs: 'cancelled' } });
  });

  it('on Postgres: work done first means the item never opens; a chat line refreshes and turns unread again', async () => {
    const store = app.get<NotificationStore>(NOTIFICATION_STORE);
    const orgId = newId();
    const userId = newId();
    const key = `payment:${newId()}`;
    const action = { recipient: { kind: 'managers', orgId } as const, orgId, kind: 'action' as const, type: 'proof_to_confirm' as const, category: 'payment' as const, tone: 'action' as const, link: { type: 'booking' as const, id: newId() }, facts: {}, key };
    await store.resolve([key], new Date());
    expect(await store.add([{ id: newId(), eventId: newId(), at: new Date(), planned: action }])).toEqual([]);
    expect(await prisma.notification.count({ where: { key } })).toBe(0);

    const conversation = newId();
    const chat = { recipient: { kind: 'user', userId } as const, orgId, kind: 'update' as const, type: 'chat_message' as const, category: 'chat' as const, tone: 'info' as const, link: { type: 'conversation' as const, id: conversation }, facts: { from: 'Tara' }, key: `chat:${conversation}`, collapse: true };
    const first = await store.add([{ id: newId(), eventId: newId(), at: new Date(Date.now() - 60_000), planned: chat }]);
    await store.markRead({ userId, orgId: null, manager: false }, 'all', new Date());
    const again = await store.add([{ id: newId(), eventId: newId(), at: new Date(), planned: { ...chat, facts: { from: 'Tara W.' } } }]);
    expect(again[0]!.id).toBe(first[0]!.id);
    const rows = await store.updates({ userId, orgId: null, manager: false }, { limit: 10 });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ facts: { from: 'Tara W.' }, readAt: null });

    // As staff, a person's own lines show only while they read as part of the business the line is about.
    expect(await store.updates({ userId, orgId, manager: false }, { limit: 10 })).toHaveLength(1);
    expect(await store.updates({ userId, orgId: newId(), manager: true }, { limit: 10 })).toEqual([]);
    expect((await store.counts({ userId, orgId: newId(), manager: false })).unreadUpdates).toBe(0);
  });

  /** A fixed-offset zone where it is midday now, so quiet hours (19:00–06:00) never get in the way. */
  const middayZone = () => {
    const offset = 12 - new Date().getUTCHours();
    return offset === 0 ? 'Etc/GMT' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`;
  };
  const registerPush = (auth: string, token: string) => http().put('/user/push-token').set('authorization', auth).send({ token, platform: 'android' }).expect(204);

  it('10.2: lines push to the readers’ devices (high for a new booking), worded, with ids in the data; a dead token is forgotten', async () => {
    const s = await booked();
    await prisma.providerOrg.update({ where: { id: s.orgId }, data: { timeZone: middayZone() } });
    const tok = (who: string) => `${who}-${s.id}`;
    await registerPush(s.owner.auth, tok('owner'));
    await registerPush(s.admin.auth, tok('admin'));
    await registerPush(s.customer.auth, tok('customer'));
    sender.outcomes.set(tok('admin'), 'invalid_token');
    const mine = () => sender.sent.filter((m) => m.data.linkId === s.id || m.token.endsWith(s.id));

    await notify(s.id);
    expect(mine().map((m) => [m.token, m.title, m.high, m.channel])).toEqual([
      [tok('owner'), 'New booking to accept', true, 'bookings_quotes'],
      [tok('admin'), 'New booking to accept', true, 'bookings_quotes'],
    ]);
    expect(mine()[0]!.data).toMatchObject({ kind: 'action', category: 'booking', linkType: 'booking', linkId: s.id });
    expect(await prisma.pushToken.count({ where: { token: tok('admin') } })).toBe(0);

    // The Admin who confirms gets nothing about it; the customer and the operator (no device) are told.
    await post(`/provider/bookings/${s.id}/confirm`, s.admin.auth, { version: 0, memberId: s.operator.memberId }).expect(200);
    await notify(s.id);
    expect(mine().slice(2).map((m) => [m.token, m.title])).toEqual([[tok('customer'), 'Booking confirmed']]);

    // A channel switched off stops its pushes (the in-app line still comes).
    await http().put('/notifications/preferences').set('authorization', s.customer.auth).send({ channels: { bookings_quotes: false } }).expect(200);
    await post(`/bookings/${s.id}/cancel`, s.customer.auth, { version: 1, reason: 'other', note: 'Change of plans' }).expect(200);
    await notify(s.id);
    expect(mine().slice(3).map((m) => [m.token, m.title])).toEqual([[tok('owner'), expect.stringMatching(/cancel/i)]]);
  });

  it('10.2 on Postgres: a push per line and event, one waiting per line, and each taken once however many runs ask', async () => {
    const queue = app.get<PushQueue>(PUSH_QUEUE);
    const notificationId = newId();
    const now = new Date();
    await prisma.notification.create({
      data: { id: notificationId, recipientKey: `u:${newId()}`, orgId: newId(), kind: 'update', type: 'booking_confirmed', category: 'booking', tone: 'done', linkType: 'booking', linkId: newId(), facts: {}, createdAt: now },
    });
    const [e1, e2] = [newId(), newId()];
    await queue.enqueue([{ id: newId(), notificationId, eventId: e1, dueAt: now }], now);
    await queue.enqueue([{ id: newId(), notificationId, eventId: e1, dueAt: now }], now);
    await queue.enqueue([{ id: newId(), notificationId, eventId: e2, dueAt: now }], now);
    expect(await prisma.notificationPush.count({ where: { notificationId } })).toBe(1);

    const since = new Date(now.getTime() - 60_000);
    const taken = (await Promise.all([1, 2, 3].map(() => queue.claimDue(new Date(now.getTime() + 1), since, 1000)))).flat().filter((t) => t.notificationId === notificationId);
    expect(taken).toHaveLength(1);
    // Once taken, the next event's push can wait again.
    await queue.enqueue([{ id: newId(), notificationId, eventId: e2, dueAt: now }], now);
    expect(await prisma.notificationPush.count({ where: { notificationId } })).toBe(2);
  });
});
