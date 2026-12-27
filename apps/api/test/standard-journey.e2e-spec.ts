import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  Area,
  AuthSession,
  Category,
  CustomerBooking,
  CustomerBookingDetail,
  InvoiceView,
  MediaUpload,
  type MediaPurpose,
  PaidJob,
  PaymentScreen,
  ProviderAvailability,
  ProviderBusiness,
  ProviderInvite,
  SetupChecklist,
  SignUpResponse,
  TeamMember,
  VerifyPhoneResponse,
} from '@sernus/contracts';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { CreateAdminUseCase } from '../src/modules/identity/application/create-admin.use-case.js';
import { VERIFICATION_SENDER } from '../src/modules/identity/application/ports/verification-sender.port.js';
import { CLOCK, type Clock } from '../src/shared/application/clock.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { FakeVerificationSender } from './fakes/identity.fakes.js';

// Requires Postgres (migrated), Redis and the MinIO from `pnpm infra:up`, with S3_* in apps/api/.env.
//
// Phase 9 "done when" (use cases §1–§6): one standard booking from sign-up to Completed, through the
// HTTP API only. Two things stand in for the world outside: the WhatsApp codes (a fake sender) and the
// worker (outbox handlers run in place). The clock jumps forward once, to 90 minutes before the start,
// because a booking must be at least 2 hours ahead and the trip opens only 2 hours before it.

const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };
const PASSWORD = 'a-long-admin-pass';
const png = () => sharp({ create: { width: 600, height: 400, channels: 3, background: { r: 102, g: 103, b: 170 } } }).png().toBuffer();

/** The real clock, or the real clock shifted forward once the test jumps ahead. */
class ShiftedClock implements Clock {
  offsetMs = 0;
  now() {
    return new Date(Date.now() + this.offsetMs);
  }
}

describe('A standard booking from sign-up to Completed (e2e, Phase 9 done when)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sender = new FakeVerificationSender();
  const clock = new ShiftedClock();
  const http = () => request(app.getHttpServer());
  const post = (path: string, auth: string, body: object = {}) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const put = (path: string, auth: string, body: object) => http().put(path).set('authorization', auth).send(body);
  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(VERIFICATION_SENDER)
      .useValue(sender)
      .overrideProvider(CLOCK)
      .useValue(clock)
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  // Outbox ids are UUIDv7 (real time, whatever the test clock says): events of this run sort after this one.
  const since = newId();

  /** Runs one outbox handler on the committed events of `type` whose payload `key` is `value` (what the worker does). */
  const runHandler = async (type: string, handler: string, key: string, value: string) => {
    const fn = app.get(OutboxHandlers).get(type, handler)!;
    // The id range keeps this to the run's events: payloads aren't indexed, and a local outbox keeps growing.
    const rows = await prisma.outboxEvent.findMany({ where: { id: { gte: since }, type, payload: { path: [key], equals: value } }, orderBy: { id: 'asc' } });
    for (const row of rows) await fn({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() });
  };

  /** Signs up with a phone number and the WhatsApp code; returns the session. */
  const signUp = async (kind: 'customer' | 'staff', name: string) => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const phone = `+62818${digits}`;
    const email = `${kind}.${Date.now()}.${digits}@example.com`;
    const { verificationToken } = SignUpResponse.parse(
      (await http().post(`/auth/${kind}/sign-up`).send({ name, phone, email, password: 'secret-pass', acceptTerms: true }).expect(201)).body,
    );
    const session = VerifyPhoneResponse.parse(
      (await http().post('/auth/phone-verification/verify').send({ verificationToken, code: sender.lastCodeTo(phone) }).expect(200)).body,
    );
    return { userId: session.userId, auth: `Bearer ${session.accessToken}` };
  };

  /** Asks for an upload, sends the PNG to storage, confirms it and lets the worker process it. */
  const upload = async (auth: string, purpose: MediaPurpose) => {
    const body = await png();
    const form = MediaUpload.parse((await post('/media/uploads', auth, { purpose, contentType: 'image/png', size: body.length }).expect(201)).body);
    const data = new FormData();
    for (const [key, value] of Object.entries(form.fields)) data.append(key, value);
    data.append('file', new Blob([Uint8Array.from(body)]));
    expect((await fetch(form.url, { method: 'POST', body: data })).ok).toBe(true);
    await post(`/media/${form.mediaId}/confirm`, auth).expect(200);
    await runHandler('MediaUploaded', 'media.process-photo', 'mediaId', form.mediaId);
    return form.mediaId;
  };

  /** An invite from the Owner, and a new staff account that signs up and joins with its code. */
  const joinAs = async (ownerAuth: string, role: 'admin' | 'operator', name: string) => {
    const { code } = ProviderInvite.parse((await post('/provider/team/invites', ownerAuth, { role }).expect(201)).body);
    const who = await signUp('staff', name);
    await post('/invites/join', who.auth, { code }).expect(200);
    return who;
  };

  it('sign-up, setup, approval, team, Book Now, confirm, trip, job, evidence, invoice, payment and Completed', async () => {
    const categories = z.array(Category).parse((await http().get('/categories').expect(200)).body);
    const areas = z.array(Area).parse((await http().get('/areas').expect(200)).body);

    // §2 Provider onboarding: the Owner signs up, fills the required steps and submits.
    const owner = await signUp('staff', 'Budi Santoso');
    const { id: orgId } = ProviderBusiness.parse((await post('/provider/business', owner.auth).expect(201)).body);
    await put('/provider/profile/basics', owner.auth, { name: `Journey AC ${orgId.slice(-6)}`, details: 'AC specialists in Bekasi.', yearsExperience: 8, categoryId: categories.find((c) => c.slug === 'ac')!.id }).expect(200);
    await put('/provider/profile/location', owner.auth, { address: 'Jl. Ahmad Yani No. 1, Bekasi', lat: -6.2383, lng: 106.9756, areaIds: [areas.find((a) => a.slug === 'bekasi')!.id] }).expect(200);
    await put('/provider/profile/working-hours', owner.auth, { days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, opens: '08:00', closes: '17:00' })) }).expect(200);
    await post('/provider/payment-methods/bank-accounts', owner.auth, { bank: 'bca', accountNumber: '1234567890', accountHolder: 'Budi Santoso' }).expect(201);
    await put('/provider/payment-methods/qris', owner.auth, { mediaId: await upload(owner.auth, 'qris_code') }).expect(200);
    await put('/provider/owner-id', owner.auth, { mediaId: await upload(owner.auth, 'ktp') }).expect(200);
    const service = z
      .object({ id: z.string() })
      .parse((await post('/provider/services', owner.auth, { serviceType: 'standard', title: 'AC cleaning', price: 150_000, duration: { kind: 'hours', hours: 1 }, maxQuantity: 1 }).expect(201)).body);
    expect(SetupChecklist.parse((await post('/provider/setup/submit', owner.auth).expect(200)).body).requiredLeft).toBe(0);

    // Sernus approves (the admin account comes from the admin command).
    const email = `admin.${Date.now()}.${Math.floor(Math.random() * 1e6)}@sernus.id`;
    await app.get(CreateAdminUseCase).execute({ email, name: 'Reviewer', password: PASSWORD });
    const sernus = AuthSession.parse((await http().post('/auth/admin/log-in').send({ email, password: PASSWORD }).expect(200)).body);
    await post(`/admin/providers/${orgId}/approve`, `Bearer ${sernus.accessToken}`).expect(200);

    // §3 Team: an Admin and an Operator join by invite.
    const admin = await joinAs(owner.auth, 'admin', 'Dewi Lestari');
    const operator = await joinAs(owner.auth, 'operator', 'Agus Pratama');
    const team = TeamMember.array().parse((await get('/provider/team', admin.auth).expect(200)).body);
    const operatorMemberId = team.find((m) => m.userId === operator.userId)!.id;

    // §4 Book Now: the customer signs up, picks a free slot 3 days ahead and books it.
    const customer = await signUp('customer', 'Tara Wijaya');
    const date = addDays(localDate(new Date(), ZONE), 3);
    const days = ProviderAvailability.parse((await http().get(`/providers/${orgId}/availability`).query({ from: date, days: '1' }).expect(200)).body).days;
    const slot = days[0]!.slots.find((s) => s.time === '10:00')!;
    expect(slot).toBeDefined();
    const booked = CustomerBooking.parse((await post('/bookings', customer.auth, { services: [{ serviceId: service.id }], start: slot.start, address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(201)).body);
    expect(booked.status).toBe('pending');
    const id = booked.id;

    // §5 The Admin confirms and assigns the Operator.
    await post(`/provider/bookings/${id}/confirm`, admin.auth, { version: 0, memberId: operatorMemberId }).expect(200);

    // Jump to 90 minutes before the start: the trip is open.
    clock.offsetMs = new Date(slot.start).getTime() - 90 * 60_000 - Date.now();
    const point = (n: number, lat: number) => ({ clientPointId: `p${n}`, lat, lng: PIN.lng, accuracy: 10, recordedAt: clock.now().toISOString() });
    await post(`/provider/jobs/${id}/start-trip`, operator.auth, { version: 1, point: point(0, PIN.lat + 0.01) }).expect(200);
    await post(`/provider/jobs/${id}/start`, operator.auth, { version: 2 }).expect(200);
    await runHandler('BookingStatusChanged', 'tracking.end-trip', 'bookingId', id);
    await post(`/provider/jobs/${id}/evidence/photos`, operator.auth, { mediaId: await upload(operator.auth, 'work_evidence') }).expect(200);
    await post(`/provider/jobs/${id}/finish`, operator.auth, { version: 3 }).expect(200);

    // §6 Invoice and payment: the Admin sends the invoice, the customer transfers with proof, the Admin confirms.
    const invoice = InvoiceView.parse((await post(`/provider/bookings/${id}/invoice/send`, admin.auth, { version: 0 }).expect(200)).body);
    expect(invoice.total).toBe(150_000);
    const screen = PaymentScreen.parse((await get(`/bookings/${id}/payment`, customer.auth).expect(200)).body);
    expect(screen).toMatchObject({ amount: 150_000, canPay: true, bank: { bank: 'bca', accountNumber: '1234567890' } });
    expect(screen.qris?.url).toBeTruthy();
    const paid = PaymentScreen.parse((await post(`/bookings/${id}/payments`, customer.auth, { method: 'bank_transfer', proofMediaId: await upload(customer.auth, 'payment_proof') }).expect(201)).body);
    const done = PaidJob.parse((await post(`/provider/bookings/${id}/payment/confirm`, admin.auth, { paymentId: paid.payments[0]!.id }).expect(200)).body);
    expect(done).toMatchObject({ id, status: 'completed' });

    // What everyone sees, and what was recorded.
    expect(CustomerBookingDetail.parse((await get(`/bookings/${id}`, customer.auth).expect(200)).body).status).toBe('completed');
    expect(InvoiceView.parse((await get(`/bookings/${id}/invoice`, customer.auth).expect(200)).body).status).toBe('paid');
    const history = await prisma.bookingStatusHistory.findMany({ where: { bookingId: id }, orderBy: { at: 'asc' } });
    expect(history.map((h) => h.to)).toEqual(['pending', 'booked', 'on_the_way', 'on_progress', 'finished', 'completed']);
    expect(await prisma.adminFeeEntry.findUnique({ where: { bookingId: id } })).toMatchObject({ orgId, amount: 0, waived: true });
  });
});
