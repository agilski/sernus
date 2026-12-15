import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, CustomerBooking, FinishedJob, InvoiceView, JobEvidence, MemberActivity, ProviderBusiness, StartTripResult } from '@sernus/contracts';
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

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: a booking is booked days ahead, then its
// start is moved to just under 2 hours from now so the trip may start. Outbox handlers are run by hand (the worker's job).

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };
const HOUR = 3_600_000;

describe('Finish and the final invoice (e2e, roadmap 9.1)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const day = (n: number) => addDays(localDate(new Date(), ZONE), n);
  const at = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).toISOString();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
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

  const account = async (kind: 'staff' | 'customer') => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62817${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, token: accessToken, auth: `Bearer ${accessToken}` };
  };

  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account('staff');
    const id = newId();
    await prisma.providerMember.create({ data: { id, orgId, userId: who.userId, role, joinedAt: new Date() } });
    return { ...who, memberId: id };
  };

  const post = (path: string, auth: string, body: Record<string, unknown>) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);

  /** A live business (AC unless `category`) with an Admin and two Operators, and a booking Booked with `operator`, starting in just under 2 hours. */
  const bookedTrip = async (category = 'ac') => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: category } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Trip ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    await prisma.workingHours.deleteMany({ where: { orgId } });
    await prisma.workingHours.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ orgId, weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 })) });
    const serviceId = newId();
    await prisma.serviceListing.create({
      data: { id: serviceId, orgId, serviceType: 'standard', title: 'AC cleaning', price: 150_000, durationKind: 'hours', durationHours: 1, maxQuantity: 1, status: 'active', createdAt: now, updatedAt: now },
    });
    const admin = await member(orgId, 'admin');
    const operator = await member(orgId, 'operator');
    const other = await member(orgId, 'operator');
    const customer = await account('customer');
    const booking = CustomerBooking.parse(
      (await post('/bookings', customer.auth, { serviceId, start: at(day(3), '10:00'), address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(201)).body,
    );
    await post(`/provider/bookings/${booking.id}/confirm`, admin.auth, { version: 0, memberId: operator.memberId }).expect(200);
    const startsIn = async (ms: number) => prisma.booking.update({ where: { id: booking.id }, data: { scheduledAt: new Date(Date.now() + ms), endsAt: new Date(Date.now() + ms + HOUR) } });
    await startsIn(2 * HOUR - 60_000);
    return { orgId, owner, admin, operator, other, customer, booking, startsIn };
  };

  const point = (id: string) => ({ clientPointId: id, lat: PIN.lat + 0.01, lng: PIN.lng, accuracy: 10, recordedAt: new Date().toISOString() });
  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);

  /** A ready work_evidence photo uploaded by `ownerId` (what media's upload and processing leave behind). */
  const photo = async (ownerId: string, purpose: 'work_evidence' | 'chat_photo' = 'work_evidence') => {
    const id = newId();
    await prisma.mediaFile.create({
      data: { id, ownerId, purpose, status: 'ready', contentType: 'image/webp', size: 1000, objectKey: `media/${id}/full.webp`, createdAt: new Date(), confirmedAt: new Date(), readyAt: new Date() },
    });
    return id;
  };

  /** Runs one handler for this booking's committed events of `type` (what the worker does). */
  const runHandler = async (type: string, handler: string, bookingId: string) => {
    const fn = app.get(OutboxHandlers).get(type, handler)!;
    const rows = await prisma.outboxEvent.findMany({ where: { type, payload: { path: ['bookingId'], equals: bookingId } }, orderBy: { id: 'asc' } });
    for (const row of rows) await fn({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() });
  };

  /** Booked, then On the way with the assigned operator. */
  const onTheWay = async (category = 'ac') => {
    const s = await bookedTrip(category);
    const { tracking } = StartTripResult.parse((await post(`/provider/jobs/${s.booking.id}/start-trip`, s.operator.auth, { version: 1, point: point('p0') }).expect(200)).body);
    return { ...s, tracking };
  };

  /** On progress: the operator started the job. */
  const onProgress = async (category = 'ac') => {
    const s = await onTheWay(category);
    await post(`/provider/jobs/${s.booking.id}/start`, s.operator.auth, { version: 2 }).expect(200);
    return s;
  };

  const addPhoto = (auth: string, bookingId: string, mediaId: string) => post(`/provider/jobs/${bookingId}/evidence/photos`, auth, { mediaId });

  const put = (path: string, auth: string, body: Record<string, unknown>) => http().put(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const finish = (auth: string, bookingId: string, body: Record<string, unknown> = { version: 3 }) => post(`/provider/jobs/${bookingId}/finish`, auth, body);
  const withPhoto = async (s: Awaited<ReturnType<typeof onProgress>>) => {
    await addPhoto(s.operator.auth, s.booking.id, await photo(s.operator.userId)).expect(200);
    return s;
  };
  const fee = async (bookingId: string) => {
    const b = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    return { adminFee: b.adminFee, adminFeeWaived: b.adminFeeWaived, charged: b.adminFeeWaived ? 0 : b.adminFee };
  };
  const extra = { description: 'Freon refill', qty: 1, unitPrice: 75_000 };
  const service = { description: 'AC cleaning', qty: 1, unitPrice: 150_000 };

  it('LC-09: finishing without a photo is refused; nothing is issued and the job stays On progress', async () => {
    const { operator, booking } = await onProgress();
    expect(errorOf((await finish(operator.auth, booking.id).expect(422)).body).code).toBe('EVIDENCE_REQUIRED');
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status).toBe('on_progress');
    expect(await prisma.invoice.count({ where: { bookingId: booking.id } })).toBe(0);
  });

  const send = (auth: string, bookingId: string, version = 0) => post(`/provider/bookings/${bookingId}/invoice/send`, auth, { version });
  const issuedEvents = (bookingId: string) => prisma.outboxEvent.findMany({ where: { type: 'InvoiceIssued', payload: { path: ['bookingId'], equals: bookingId } }, orderBy: { id: 'asc' } });

  it('LC-10: the operator finishes with a photo: Finished with a draft the customer can’t see; the Admin sends it; evidence locks; logs record it', async () => {
    const s = await withPhoto(await onProgress());
    const { owner, admin, operator, customer, booking } = s;
    const f = await fee(booking.id);
    const done = FinishedJob.parse((await finish(operator.auth, booking.id).expect(200)).body);
    expect(done).toMatchObject({ id: booking.id, status: 'finished', version: 4, operatorMemberId: operator.memberId });
    expect(done.invoice).toMatchObject({
      bookingId: booking.id,
      status: 'draft',
      version: 0,
      revision: 0,
      lines: [{ ...service, amount: 150_000 }],
      subtotal: 150_000,
      adminFee: f.adminFee,
      adminFeeWaived: f.adminFeeWaived,
      adminFeeCharged: f.charged,
      total: 150_000 + f.charged,
      issuedAt: null,
      updatedByProvider: false,
      earlier: [],
    });
    expect(await prisma.bookingStatusHistory.findFirstOrThrow({ where: { bookingId: booking.id }, orderBy: { at: 'desc' } })).toMatchObject({ from: 'on_progress', to: 'finished', actorId: operator.userId });
    // The draft: the team sees it, the customer doesn't, nothing goes out yet.
    expect(InvoiceView.parse((await get(`/provider/bookings/${booking.id}/invoice`, operator.auth).expect(200)).body)).toEqual(done.invoice);
    await get(`/bookings/${booking.id}/invoice`, customer.auth).expect(404);
    expect(await issuedEvents(booking.id)).toEqual([]);
    // Send invoice: an operator can't; the Admin does; then the customer sees revision 1.
    await send(operator.auth, booking.id).expect(403);
    const sent = InvoiceView.parse((await send(admin.auth, booking.id).expect(200)).body);
    expect(sent).toMatchObject({ status: 'issued', version: 1, revision: 1, total: 150_000 + f.charged, updatedByProvider: false });
    expect(sent.issuedAt).not.toBeNull();
    expect(InvoiceView.parse((await get(`/bookings/${booking.id}/invoice`, customer.auth).expect(200)).body)).toEqual(sent);
    expect((await issuedEvents(booking.id)).map((e) => e.payload)).toEqual([expect.objectContaining({ bookingId: booking.id, revision: 1, total: 150_000 + f.charged, customerId: customer.userId })]);
    expect(errorOf((await send(owner.auth, booking.id, 1).expect(422)).body).code).toBe('INVOICE_SENT');
    // The customer sees the evidence now; it no longer changes.
    expect(JobEvidence.parse((await get(`/bookings/${booking.id}/evidence`, customer.auth).expect(200)).body).editable).toBe(false);
    expect(errorOf((await addPhoto(operator.auth, booking.id, await photo(operator.userId)).expect(422)).body).code).toBe('EVIDENCE_LOCKED');
    expect(errorOf((await finish(operator.auth, booking.id, { version: 4 }).expect(422)).body).code).toBe('INVALID_TRANSITION');
    // The activity log: a finished line in the operator's log.
    await runHandler('BookingStatusChanged', 'providers.job-steps', booking.id);
    const log = (await get(`/provider/team/members/${operator.memberId}/activity?filter=jobs`, owner.auth).expect(200)).body as unknown[];
    expect(log.map((l) => MemberActivity.parse(l)).filter((l) => l.kind === 'finished')).toEqual([expect.objectContaining({ category: 'job', actorId: operator.userId, bookingId: booking.id })]);
  });

  it('LC-10a: the Owner or an Admin finishes with their own lines; an operator can’t send lines; another operator can’t finish', async () => {
    const s = await withPhoto(await onProgress());
    expect(errorOf((await finish(s.operator.auth, s.booking.id, { version: 3, lines: [service, extra] }).expect(403)).body).code).toBe('FORBIDDEN');
    await finish(s.other.auth, s.booking.id).expect(403);
    const done = FinishedJob.parse((await finish(s.admin.auth, s.booking.id, { version: 3, lines: [service, extra] }).expect(200)).body);
    expect(done.invoice).toMatchObject({ status: 'draft', subtotal: 225_000, lines: [{ ...service, amount: 150_000 }, { ...extra, amount: 75_000 }] });
    expect(await prisma.bookingStatusHistory.findFirstOrThrow({ where: { bookingId: s.booking.id }, orderBy: { at: 'desc' } })).toMatchObject({ to: 'finished', actorId: s.admin.userId });
    // Lines the invoice refuses stop the Finish: nothing changes.
    const t = await withPhoto(await onProgress());
    expect(errorOf((await finish(t.owner.auth, t.booking.id, { version: 3, lines: [{ description: 'Nothing', qty: 1, unitPrice: 0 }] }).expect(422)).body).code).toBe('INVOICE_EMPTY');
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: t.booking.id } })).status).toBe('on_progress');
    expect(await prisma.invoice.count({ where: { bookingId: t.booking.id } })).toBe(0);
  });

  it('LC-10b: Massage (photos off) finishes without a photo', async () => {
    const { operator, booking } = await onProgress('massage');
    expect(FinishedJob.parse((await finish(operator.auth, booking.id).expect(200)).body).status).toBe('finished');
  });

  it('LC-11: the Owner or an Admin edits the draft in place, then each edit after sending is a new revision the customer sees; locked once paid', async () => {
    const s = await withPhoto(await onProgress());
    const { admin, owner, operator, other, customer, booking } = s;
    await finish(operator.auth, booking.id).expect(200);
    // The draft: extras added in place, still revision 0, nothing sent.
    const drafted = InvoiceView.parse((await put(`/provider/bookings/${booking.id}/invoice`, admin.auth, { version: 0, lines: [service, extra] }).expect(200)).body);
    expect(drafted).toMatchObject({ status: 'draft', version: 1, revision: 0, subtotal: 225_000 });
    await get(`/bookings/${booking.id}/invoice`, customer.auth).expect(404);
    await send(admin.auth, booking.id, 0).expect(409);
    expect(InvoiceView.parse((await send(admin.auth, booking.id, 1).expect(200)).body)).toMatchObject({ revision: 1, subtotal: 225_000 });
    // After sending: a new revision, with the earlier one.
    const edited = InvoiceView.parse((await put(`/provider/bookings/${booking.id}/invoice`, owner.auth, { version: 2, lines: [service] }).expect(200)).body);
    expect(edited).toMatchObject({ status: 'issued', version: 3, revision: 2, subtotal: 150_000, updatedByProvider: true });
    expect(edited.earlier).toEqual([expect.objectContaining({ revision: 1, subtotal: 225_000, lines: [{ ...service, amount: 150_000 }, { ...extra, amount: 75_000 }] })]);
    expect(InvoiceView.parse((await get(`/bookings/${booking.id}/invoice`, customer.auth).expect(200)).body)).toEqual(edited);
    expect((await issuedEvents(booking.id)).map((e) => (e.payload as { revision: number }).revision)).toEqual([1, 2]);
    // The same lines again: no new revision.
    expect(InvoiceView.parse((await put(`/provider/bookings/${booking.id}/invoice`, owner.auth, { version: 3, lines: [service] }).expect(200)).body).revision).toBe(2);
    // An operator can't edit; an older version is a conflict; other people see nothing.
    await put(`/provider/bookings/${booking.id}/invoice`, operator.auth, { version: 3, lines: [extra] }).expect(403);
    await put(`/provider/bookings/${booking.id}/invoice`, admin.auth, { version: 2, lines: [extra] }).expect(409);
    await get(`/provider/bookings/${booking.id}/invoice`, other.auth).expect(404);
    const stranger = await account('customer');
    await get(`/bookings/${booking.id}/invoice`, stranger.auth).expect(404);
    const elsewhere = await onProgress();
    await get(`/provider/bookings/${booking.id}/invoice`, elsewhere.admin.auth).expect(404);
    await put(`/provider/bookings/${booking.id}/invoice`, elsewhere.admin.auth, { version: 3, lines: [extra] }).expect(404);
    await send(elsewhere.admin.auth, booking.id, 3).expect(404);
    expect(await prisma.invoiceRevision.count({ where: { invoice: { bookingId: booking.id }, revision: { gte: 1 } } })).toBe(2);
    // Paid (9.3 sets it): no more edits.
    await prisma.invoice.update({ where: { bookingId: booking.id }, data: { status: 'paid' } });
    expect(errorOf((await put(`/provider/bookings/${booking.id}/invoice`, admin.auth, { version: 3, lines: [extra] }).expect(422)).body).code).toBe('INVOICE_LOCKED');
  });

  it('no invoice before Finish', async () => {
    const { admin, customer, booking } = await onProgress();
    await get(`/provider/bookings/${booking.id}/invoice`, admin.auth).expect(404);
    await get(`/bookings/${booking.id}/invoice`, customer.auth).expect(404);
  });

  it('two Finishes at once: one wins, one invoice', async () => {
    const s = await withPhoto(await onProgress());
    const codes = (await Promise.all([finish(s.operator.auth, s.booking.id), finish(s.admin.auth, s.booking.id)])).map((r) => r.status).sort((a, b) => a - b);
    expect(codes).toEqual([200, 409]);
    expect(await prisma.invoice.count({ where: { bookingId: s.booking.id } })).toBe(1);
  });

  it('an edit and a send of the same version at once: one wins', async () => {
    const s = await withPhoto(await onProgress());
    await finish(s.operator.auth, s.booking.id).expect(200);
    const codes = (await Promise.all([put(`/provider/bookings/${s.booking.id}/invoice`, s.admin.auth, { version: 0, lines: [extra] }), send(s.owner.auth, s.booking.id, 0)])).map((r) => r.status).sort((a, b) => a - b);
    expect(codes).toEqual([200, 409]);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { bookingId: s.booking.id } })).version).toBe(1);
  });

  it('two sends at once: one wins, one sent revision', async () => {
    const s = await withPhoto(await onProgress());
    await finish(s.operator.auth, s.booking.id).expect(200);
    const codes = (await Promise.all([send(s.admin.auth, s.booking.id, 0), send(s.owner.auth, s.booking.id, 0)])).map((r) => r.status).sort((a, b) => a - b);
    expect(codes).toEqual([200, 409]);
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { bookingId: s.booking.id } });
    expect(invoice).toMatchObject({ status: 'issued', version: 1, revision: 1 });
    expect(await prisma.invoiceRevision.count({ where: { invoiceId: invoice.id, revision: { gte: 1 } } })).toBe(1);
    expect(await issuedEvents(s.booking.id)).toHaveLength(1);
  });

  it('removing the last photo while finishing: never Finished without a photo', async () => {
    const s = await onProgress();
    const mediaId = await photo(s.operator.userId);
    await addPhoto(s.operator.auth, s.booking.id, mediaId).expect(200);
    const [done, removed] = await Promise.all([finish(s.operator.auth, s.booking.id), http().delete(`/provider/jobs/${s.booking.id}/evidence/photos/${mediaId}`).set('authorization', s.operator.auth)]);
    const status = (await prisma.booking.findUniqueOrThrow({ where: { id: s.booking.id } })).status;
    const photos = await prisma.jobEvidencePhoto.count({ where: { bookingId: s.booking.id } });
    if (done.status === 200) {
      expect([status, photos, removed.status]).toEqual(['finished', 1, 422]);
    } else {
      expect([status, photos, done.status, removed.status]).toEqual(['on_progress', 0, 422, 200]);
    }
  });
});
