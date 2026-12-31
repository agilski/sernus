import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, ChatMessage, ChatMessagePage, ChatThread, ChatThreadPage, ChatUnread, CustomerBooking, MediaView, ProviderBusiness } from '@sernus/contracts';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import type { AddressInfo } from 'node:net';
import { ConfigService } from '@nestjs/config';
import type { Server as HttpServer } from 'node:http';
import type { Env } from '../src/config/env.js';
import { RedisIoAdapter } from '../src/shared/infrastructure/realtime/redis-io.adapter.js';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';
import { STORAGE } from '../src/modules/media/application/ports/storage.port.js';
import { FakeStorage } from './fakes/media.fakes.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: bookings are a few days ahead.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };

describe('Chat (e2e, roadmap 7.2)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let url: string;
  const open: ClientSocket[] = [];
  const http = () => request(app.getHttpServer());
  const day = (n: number) => addDays(localDate(new Date(), ZONE), n);
  const at = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).toISOString();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideProvider(STORAGE)
      .useValue(new FakeStorage())
      .compile();
    app = moduleRef.createNestApplication();
    const adapter = new RedisIoAdapter(app, app.get<ConfigService<Env, true>>(ConfigService).get('REDIS_URL', { infer: true }), ['http://localhost:3001']);
    adapter.connectToRedis();
    app.useWebSocketAdapter(adapter);
    await app.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${((app.getHttpServer() as unknown as HttpServer).address() as AddressInfo).port}`;
    prisma = app.get(PrismaService);
  });

  afterEach(() => {
    for (const s of open.splice(0)) s.disconnect();
  });

  afterAll(async () => {
    await app.close();
  });

  const account = async (kind: 'staff' | 'customer' | 'admin') => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62817${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken, refreshToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}`, token: accessToken, refreshToken };
  };

  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account('staff');
    const id = newId();
    await prisma.providerMember.create({ data: { id, orgId, userId: who.userId, role, joinedAt: new Date() } });
    return { ...who, memberId: id };
  };

  /** A live business open 08:00–17:00 every day with one hourly service; the Owner (takes jobs), an Admin (doesn't) and an Operator. */
  const business = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Live ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    await prisma.workingHours.deleteMany({ where: { orgId } });
    await prisma.workingHours.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ orgId, weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 })) });
    const serviceId = newId();
    await prisma.serviceListing.create({
      data: { id: serviceId, orgId, serviceType: 'standard', title: 'AC cleaning', price: 150_000, durationKind: 'hours', durationHours: 1, maxQuantity: 1, status: 'active', createdAt: now, updatedAt: now },
    });
    const { id: ownerMemberId } = await prisma.providerMember.findFirstOrThrow({ where: { orgId, role: 'owner' } });
    const admin = await member(orgId, 'admin');
    const operator = await member(orgId, 'operator');
    /** A Pending booking by a new customer (one ongoing service per customer and business), or by `customer`. */
    const book = async (time = '10:00', customer?: { auth: string; userId: string; token: string }) => {
      const who = customer ?? (await account('customer'));
      const booking = CustomerBooking.parse(
        (await http().post('/bookings').set('authorization', who.auth).set('idempotency-key', newId()).send({ services: [{ serviceId }], start: at(day(3), time), address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(201)).body,
      );
      return { ...booking, customer: who };
    };
    return { orgId, serviceId, owner: { ...owner, memberId: ownerMemberId }, admin, operator, book };
  };

  const post = (path: string, auth: string, body: Record<string, unknown>) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const confirm = (auth: string, id: string, body: Record<string, unknown>) => post(`/provider/bookings/${id}/confirm`, auth, body);
  const outbox = async (type: string, match: Record<string, string>) => {
    const rows = await prisma.outboxEvent.findMany({ where: { type, AND: Object.entries(match).map(([k, v]) => ({ payload: { path: [k], equals: v } })) }, orderBy: { occurredAt: 'asc' } });
    return rows.map((row) => ({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() }));
  };


  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);
  const code = (res: { body: unknown }) => errorOf(res.body).code;
  /** Runs messaging's reactions (the worker's job) to a booking's status change and to its operator being given or moved. */
  const lines = async (bookingId: string, to: string) => {
    for (const event of await outbox('BookingStatusChanged', { bookingId, to })) await app.get(OutboxHandlers).get('BookingStatusChanged', 'messaging.booking-lines')!(event);
  };
  const joins = async (bookingId: string, memberId: string) => {
    for (const event of await outbox('OperatorAssigned', { bookingId, memberId })) await app.get(OutboxHandlers).get('OperatorAssigned', 'messaging.operator-joins')!(event);
  };
  const send = (path: string, auth: string, body: Record<string, unknown>) => post(path, auth, body);
  const page = async (path: string, auth: string) => ChatMessagePage.parse((await get(path, auth).expect(200)).body);
  const said = (p: { items: { body: string | null; status: { event: string } | null; kind: string }[] }) => p.items.map((m) => m.body ?? m.status?.event ?? m.kind);
  const photo = async (ownerId: string) => {
    const id = newId();
    await prisma.mediaFile.create({
      data: { id, ownerId, purpose: 'chat_photo', status: 'ready', contentType: 'image/webp', size: 1000, objectKey: `media/${id}/full.webp`, createdAt: new Date(), confirmedAt: new Date(), readyAt: new Date() },
    });
    return id;
  };

  /** A connected socket; a round trip makes sure the server has put it in its rooms. */
  const connect = async (who: { token: string }) => {
    const socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { token: who.token } });
    open.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    await socket.timeout(3000).emitWithAck('booking.unsubscribe', { bookingId: newId() });
    return socket;
  };
  const collect = (socket: ClientSocket, event = 'booking.status_changed') => {
    const got: unknown[] = [];
    socket.on(event, (p: unknown) => got.push(p));
    return got;
  };
  const settle = () => new Promise((r) => setTimeout(r, 300));
  const until = async (check: () => boolean, ms = 3000) => {
    const end = Date.now() + ms;
    while (!check()) {
      if (Date.now() > end) throw new Error('timed out');
      await new Promise((r) => setTimeout(r, 25));
    }
  };


  it('CH-01: Ask a question opens the one thread with a live business; both sides write and read', async () => {
    const { orgId, admin } = await business();
    const ani = await account('customer');
    const opened = ChatThread.parse((await post('/chats', ani.auth, { orgId }).expect(200)).body);
    expect(ChatThread.parse((await post('/chats', ani.auth, { orgId }).expect(200)).body).id).toBe(opened.id);
    expect(opened).toMatchObject({ orgId, canSend: true, openBooking: null });
    // Nothing sent yet: not in either list.
    expect(ChatThreadPage.parse((await get('/chats', ani.auth).expect(200)).body).items).toEqual([]);
    expect(ChatThreadPage.parse((await get('/provider/chats', admin.auth).expect(200)).body).items).toEqual([]);

    const socket = await connect(ani);
    const got = collect(socket, 'message.sent');
    const asked = ChatMessage.parse((await send(`/chats/${opened.id}/messages`, ani.auth, { kind: 'text', body: 'Bisa servis besok?' }).expect(201)).body);
    expect(asked.sender).toMatchObject({ userId: ani.userId, role: 'customer' });
    const reply = ChatMessage.parse((await send(`/provider/chats/${opened.id}/messages`, admin.auth, { kind: 'text', body: 'Bisa, jam 9' }).expect(201)).body);
    expect(reply.sender).toMatchObject({ userId: admin.userId, role: 'admin' });
    await until(() => got.length === 2);
    expect(got.map((m) => ChatMessage.parse(m).id)).toEqual([asked.id, reply.id]);

    const list = ChatThreadPage.parse((await get('/provider/chats', admin.auth).expect(200)).body);
    expect(list.items.map((t) => [t.id, t.customer.userId, t.lastMessage.body])).toEqual([[opened.id, ani.userId, 'Bisa, jam 9']]);
    // Threads opened later with nothing in them don't take a page's place.
    for (let i = 0; i < 2; i++) await post('/chats', (await account('customer')).auth, { orgId }).expect(200);
    expect(ChatThreadPage.parse((await get('/provider/chats?limit=1', admin.auth).expect(200)).body).items.map((t) => t.id)).toEqual([opened.id]);
    expect(said(await page(`/chats/${opened.id}/messages`, ani.auth))).toEqual(['Bisa servis besok?', 'Bisa, jam 9']);
    expect(said(await page(`/chats/${opened.id}/messages?after=${asked.id}`, ani.auth))).toEqual(['Bisa, jam 9']);
    expect(await prisma.outboxEvent.count({ where: { type: 'MessageSent', payload: { path: ['conversationId'], equals: opened.id } } })).toBe(2);

    // Not live, someone else's thread, another business: not found.
    const draft = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', (await account('staff')).auth).expect(201)).body);
    expect(code(await post('/chats', ani.auth, { orgId: draft.id }).expect(404))).toBe('NOT_FOUND');
    const stranger = await account('customer');
    expect(code(await get(`/chats/${opened.id}`, stranger.auth).expect(404))).toBe('NOT_FOUND');
    expect(code(await send(`/chats/${opened.id}/messages`, stranger.auth, { kind: 'text', body: 'hi' }).expect(404))).toBe('NOT_FOUND');
    const other = await business();
    expect(code(await get(`/provider/chats/${opened.id}/messages`, other.admin.auth).expect(404))).toBe('NOT_FOUND');
  });

  it('15.6: each reader has their own unread count and marks it read; the list names the last sender', async () => {
    const { orgId, admin } = await business();
    const ani = await account('customer');
    const thread = ChatThread.parse((await post('/chats', ani.auth, { orgId }).expect(200)).body);
    expect(thread.operators).toEqual([]);
    expect(ChatUnread.parse((await get('/chats/unread', ani.auth).expect(200)).body)).toEqual({ threads: 0 });

    await send(`/provider/chats/${thread.id}/messages`, admin.auth, { kind: 'text', body: 'Halo' }).expect(201);
    const last = ChatMessage.parse((await send(`/provider/chats/${thread.id}/messages`, admin.auth, { kind: 'text', body: 'Bisa jam 9?' }).expect(201)).body);
    const [row] = ChatThreadPage.parse((await get('/chats', ani.auth).expect(200)).body).items;
    expect(row).toMatchObject({ unreadCount: 2, lastMessage: { senderId: admin.userId, senderRole: 'admin' } });
    expect(ChatUnread.parse((await get('/chats/unread', ani.auth).expect(200)).body)).toEqual({ threads: 1 });
    expect(ChatUnread.parse((await get('/provider/chats/unread', admin.auth).expect(200)).body)).toEqual({ threads: 0 });

    await post(`/chats/${thread.id}/read`, ani.auth, { messageId: last.id }).expect(204);
    expect(ChatThreadPage.parse((await get('/chats', ani.auth).expect(200)).body).items[0]!.unreadCount).toBe(0);
    expect(ChatUnread.parse((await get('/chats/unread', ani.auth).expect(200)).body)).toEqual({ threads: 0 });
    // Marking an older message leaves the mark where it is.
    await post(`/chats/${thread.id}/read`, ani.auth, { messageId: row!.lastMessage.id }).expect(204);
    expect(ChatThreadPage.parse((await get('/chats', ani.auth).expect(200)).body).items[0]!.unreadCount).toBe(0);

    await send(`/chats/${thread.id}/messages`, ani.auth, { kind: 'text', body: 'Bisa' }).expect(201);
    expect(ChatThreadPage.parse((await get('/provider/chats', admin.auth).expect(200)).body).items[0]!.unreadCount).toBe(1);

    const stranger = await account('customer');
    expect(code(await post(`/chats/${thread.id}/read`, stranger.auth, { messageId: last.id }).expect(404))).toBe('NOT_FOUND');
    expect(code(await post(`/chats/${thread.id}/read`, ani.auth, { messageId: newId() }).expect(404))).toBe('NOT_FOUND');
  });

  it('CH-02, CH-03: a booking adds its card and lines; the operator joins, reads earlier messages, and after a reassign reads only up to leaving', async () => {
    const { owner, admin, operator, book } = await business();
    const booking = await book('10:00');
    const ani = booking.customer;
    await lines(booking.id, 'pending');
    const [thread] = ChatThreadPage.parse((await get('/chats', ani.auth).expect(200)).body).items;
    expect(ChatThread.parse((await get(`/chats/${thread!.id}`, ani.auth).expect(200)).body).openBooking).toMatchObject({ id: booking.id, status: 'pending' });
    await send(`/chats/${thread!.id}/messages`, ani.auth, { kind: 'text', body: 'Sebelum operator' }).expect(201);
    expect(code(await get(`/provider/chats/${thread!.id}`, operator.auth).expect(404))).toBe('NOT_FOUND');

    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    await joins(booking.id, operator.memberId);
    await lines(booking.id, 'booked');
    const forOperator = await page(`/provider/chats/${thread!.id}/messages`, operator.auth);
    expect(said(forOperator)).toEqual(['booking_card', 'Sebelum operator', 'operator_joined', 'booking_status']);
    expect(forOperator.items[0]!.booking).toMatchObject({ id: booking.id, status: 'booked' });
    expect(forOperator.items[3]!.status).toMatchObject({ event: 'booking_status', to: 'booked', actorKind: 'member' });
    expect(ChatThread.parse((await get(`/chats/${thread!.id}`, ani.auth).expect(200)).body).operators.map((o) => o.userId)).toEqual([operator.userId]);
    await send(`/provider/chats/${thread!.id}/messages`, operator.auth, { kind: 'text', body: 'Saya datang besok' }).expect(201);
    expect(ChatThreadPage.parse((await get('/provider/chats', operator.auth).expect(200)).body).items.map((t) => t.id)).toEqual([thread!.id]);

    await post(`/provider/bookings/${booking.id}/assign`, admin.auth, { version: 1, memberId: owner.memberId }).expect(200);
    await joins(booking.id, owner.memberId);
    await send(`/chats/${thread!.id}/messages`, ani.auth, { kind: 'text', body: 'Setelah ganti' }).expect(201);
    const after = ChatThread.parse((await get(`/provider/chats/${thread!.id}`, operator.auth).expect(200)).body);
    expect(after.canSend).toBe(false);
    expect(after.readUntil).not.toBeNull();
    expect(after.operators).toEqual([]);
    expect(ChatThread.parse((await get(`/chats/${thread!.id}`, ani.auth).expect(200)).body).operators.map((o) => o.userId)).toEqual([owner.userId]);
    expect(said(await page(`/provider/chats/${thread!.id}/messages`, operator.auth)).slice(-2)).toEqual(['Saya datang besok', 'operator_left']);
    expect(code(await send(`/provider/chats/${thread!.id}/messages`, operator.auth, { kind: 'text', body: 'Masih?' }).expect(422))).toBe('CHAT_READ_ONLY');
    expect(said(await page(`/chats/${thread!.id}/messages`, ani.auth)).slice(-3)).toEqual(['operator_left', 'operator_joined', 'Setelah ganti']);
    // A retried event adds nothing twice, and sends nothing again.
    const adminSocket = await connect(admin);
    const again = collect(adminSocket, 'message.sent');
    await joins(booking.id, owner.memberId);
    await lines(booking.id, 'booked');
    await settle();
    expect(again).toEqual([]);
    expect(await prisma.message.count({ where: { conversationId: thread!.id } })).toBe(8);
  });

  it('CH-04: a photo is attached to its message and opens for whoever may read it', async () => {
    const { orgId, admin, operator } = await business();
    const ani = await account('customer');
    const thread = ChatThread.parse((await post('/chats', ani.auth, { orgId }).expect(200)).body);
    const mine = await photo(ani.userId);
    const sent = ChatMessage.parse((await send(`/chats/${thread.id}/messages`, ani.auth, { kind: 'photo', mediaId: mine, body: 'AC bocor' }).expect(201)).body);
    expect(sent.photo).toMatchObject({ id: mine, status: 'ready' });
    expect(sent.photo!.url).toContain(mine);
    expect(await prisma.mediaFile.findUniqueOrThrow({ where: { id: mine } })).toMatchObject({ subjectType: 'chat_message', subjectId: sent.id });
    expect(MediaView.parse((await get(`/media/${mine}`, admin.auth).expect(200)).body).url).not.toBeNull();
    expect(code(await get(`/media/${mine}`, operator.auth).expect(404))).toBe('NOT_FOUND');
    expect(code(await get(`/media/${mine}`, (await account('customer')).auth).expect(404))).toBe('NOT_FOUND');
    // Someone else's upload can't be sent.
    const budis = await photo((await account('customer')).userId);
    await send(`/chats/${thread.id}/messages`, ani.auth, { kind: 'photo', mediaId: budis }).expect((res) => expect([403, 404, 422]).toContain(res.status));
    expect(await prisma.message.count({ where: { conversationId: thread.id } })).toBe(1);
  });

  it('CH-07: a phone number or WhatsApp link is sent only after the sender confirms', async () => {
    const { orgId } = await business();
    const ani = await account('customer');
    const thread = ChatThread.parse((await post('/chats', ani.auth, { orgId }).expect(200)).body);
    expect(code(await send(`/chats/${thread.id}/messages`, ani.auth, { kind: 'text', body: 'WA saya 0812-3456-7890' }).expect(422))).toBe('CONTACT_DETAILS');
    expect(await prisma.message.count({ where: { conversationId: thread.id } })).toBe(0);
    await send(`/chats/${thread.id}/messages`, ani.auth, { kind: 'text', body: 'WA saya 0812-3456-7890', confirmContact: true }).expect(201);
    expect(code(await send(`/chats/${thread.id}/messages`, ani.auth, { kind: 'status', body: 'x' }).expect(400))).toBe('VALIDATION_FAILED');
  });

  it('CH-05: an operator sees only customers whose job is or was theirs, and gets only their messages live', async () => {
    const { orgId, admin, operator, book } = await business();
    const theirs = await book('10:00');
    await lines(theirs.id, 'pending');
    await confirm(admin.auth, theirs.id, { version: 0, memberId: operator.memberId }).expect(200);
    await joins(theirs.id, operator.memberId);
    const someoneElse = await account('customer');
    const elsewhere = ChatThread.parse((await post('/chats', someoneElse.auth, { orgId }).expect(200)).body);
    const socket = await connect(operator);
    const got = collect(socket, 'message.sent');
    await send(`/chats/${elsewhere.id}/messages`, someoneElse.auth, { kind: 'text', body: 'not for the operator' }).expect(201);
    const [thread] = ChatThreadPage.parse((await get('/chats', theirs.customer.auth).expect(200)).body).items;
    await send(`/chats/${thread!.id}/messages`, theirs.customer.auth, { kind: 'text', body: 'for the operator' }).expect(201);
    await until(() => got.length === 1);
    await settle();
    expect(got.map((m) => ChatMessage.parse(m).body)).toEqual(['for the operator']);
    expect(ChatThreadPage.parse((await get('/provider/chats', operator.auth).expect(200)).body).items.map((t) => t.id)).toEqual([thread!.id]);
    expect(ChatThreadPage.parse((await get('/provider/chats', admin.auth).expect(200)).body).items.map((t) => t.id).sort()).toEqual([thread!.id, elsewhere.id].sort());
  });
});
