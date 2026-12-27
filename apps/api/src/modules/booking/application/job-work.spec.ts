import { beforeEach, describe, expect, it } from 'vitest';
import type { ProviderMemberRole } from '@sernus/contracts';
import { FakeEvidenceSources, InMemoryEvidence } from '../../../../test/fakes/evidence.fakes.js';
import { FakeBookingOperators, FakeBookingProviders, FakeBookingTeam, FakeReferenceCounter, InMemoryBookings, waivedFee } from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { Booking, type BookingProps } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { JobMembers } from './job-members.js';
import { CompleteJobUseCase, FinishJobUseCase, JobEvidenceUseCase, StartJobUseCase, type FinishingJob } from './job-work.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const OTHER_ORG = '0190a000-0000-7000-8000-0000000000bb';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const OP_USER = '0190a000-0000-7000-8000-000000000e01';
const OP_MEMBER = '0190a000-0000-7000-8000-000000000f01';
const ADMIN_USER = '0190a000-0000-7000-8000-000000000e02';
const OTHER_OP = '0190a000-0000-7000-8000-000000000e03';
const M = (n: number) => `0190a000-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`;
const start = new Date('2026-12-20T03:00:00Z');
const at = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
const as = (userId: string, role: ProviderMemberRole = 'operator', orgId = ORG) => ({ userId, orgId, role });
const operator = as(OP_USER);
const admin = as(ADMIN_USER, 'admin');
const customer = { userId: CUSTOMER, kind: 'customer' as const, sessionId: 's' };

let providers: FakeBookingProviders;
let bookings: InMemoryBookings;
let evidence: InMemoryEvidence;
let sources: FakeEvidenceSources;
let now: Date;
let startJob: StartJobUseCase;
let work: JobEvidenceUseCase;
let finishJob: FinishJobUseCase;
let completeJob: CompleteJobUseCase;

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof RuleViolationError ? e.code : (e as Error).constructor.name;
  }
  return 'no error';
};

/** The booking moved to `status` by the assigned operator. */
const setStatus = (status: 'on_the_way' | 'on_progress' | 'finished') => {
  const assigned = { kind: 'member' as const, userId: OP_USER, orgId: ORG, role: 'operator' as const, assigned: true };
  const b = Booking.restore(bookings.rows.get(B1)!.snapshot());
  if (b.snapshot().status === 'booked') b.startTrip({ actor: assigned, now: at(-30) });
  if (status !== 'on_the_way' && b.snapshot().status === 'on_the_way') b.startWork({ actor: assigned, now: at(0) });
  if (status === 'finished') b.finish({ actor: assigned, now: at(60) });
  bookings.rows.set(B1, Booking.restore({ ...b.snapshot(), version: b.snapshot().version + 1 }));
};

beforeEach(() => {
  bookings = new InMemoryBookings();
  const team = new FakeBookingTeam();
  team.people = [
    { orgId: ORG, memberId: OP_MEMBER, userId: OP_USER, name: 'Rudi' },
    { orgId: ORG, memberId: '0190a000-0000-7000-8000-000000000f02', userId: ADMIN_USER, name: 'Siti' },
    { orgId: ORG, memberId: '0190a000-0000-7000-8000-000000000f03', userId: OTHER_OP, name: 'Agus' },
  ];
  const operators = new FakeBookingOperators();
  operators.operators.set(B1, OP_MEMBER);
  evidence = new InMemoryEvidence();
  sources = new FakeEvidenceSources();
  for (let i = 0; i < 12; i++) sources.uploads.set(M(i), OP_USER);
  const uow = new FakeUnitOfWork();
  now = at(-10);
  const clock = { now: () => now };
  const store = new BookingStore(bookings, waivedFee, new FakeReferenceCounter(), { namesOf: async () => new Map() }, uow);
  const jobs = new JobMembers(team, operators);
  startJob = new StartJobUseCase(store, jobs, evidence, sources, uow, clock);
  work = new JobEvidenceUseCase(bookings, evidence, sources, jobs, uow, clock);
  providers = new FakeBookingProviders();
  finishJob = new FinishJobUseCase(store, evidence, sources, jobs, providers, uow, clock);
  completeJob = new CompleteJobUseCase(bookings, store, jobs, uow, clock);
  const b = Booking.create({
    id: B1,
    referenceNo: 'SRN-2612-0001',
    customerId: CUSTOMER,
    orgId: ORG,
    services: [{ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 1, unitPrice: 150_000, hours: 1 }],
    startsAt: start,
    endsAt: at(60),
    allDay: false,
    adminFee: { amount: 5_000, waived: true },
    address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
    now: at(-48 * 60),
  });
  b.confirm({ actor: { kind: 'member', userId: ADMIN_USER, orgId: ORG, role: 'admin', assigned: false }, now: at(-24 * 60) });
  bookings.rows.set(B1, Booking.restore({ ...b.snapshot(), version: 1 }));
});

describe('StartJobUseCase (On the way → On progress)', () => {
  it('the member on the job starts it', async () => {
    setStatus('on_the_way');
    expect(await startJob.execute(operator, B1, { version: 2 })).toEqual({ id: B1, status: 'on_progress', version: 3, operatorMemberId: OP_MEMBER });
    expect(bookings.announced.at(-1)).toMatchObject({ type: 'BookingStatusChanged', payload: { from: 'on_the_way', to: 'on_progress', actorId: OP_USER } });
  });

  it('nobody else, even an Admin; not before the trip; an old screen is a conflict', async () => {
    expect(await codeOf(startJob.execute(operator, B1, { version: 1 }))).toBe('INVALID_TRANSITION');
    setStatus('on_the_way');
    expect(await codeOf(startJob.execute(admin, B1, { version: 2 }))).toBe('ForbiddenError');
    expect(await codeOf(startJob.execute(as(OTHER_OP), B1, { version: 2 }))).toBe('ForbiddenError');
    expect(await codeOf(startJob.execute(operator, B1, { version: 1 }))).toBe('ConflictError');
    expect(await codeOf(startJob.execute(as(OP_USER, 'operator', OTHER_ORG), B1, { version: 2 }))).toBe('NotFoundError');
  });
});

describe('A job keeps the photo rule it started with (13.3)', () => {
  it('photos stay required after Sernus turns them off for the category', async () => {
    setStatus('on_the_way');
    await startJob.execute(operator, B1, { version: 2 });
    expect(evidence.photoRules.get(B1)).toBe(true);
    sources.required.set(ORG, false);
    await work.addPhoto(operator, B1, { mediaId: M(0) });
    expect((await work.forTeam(operator, B1)).photosRequired).toBe(true);
  });

  it('photos stay off after Sernus turns them on, so the job can finish without one', async () => {
    sources.required.set(ORG, false);
    setStatus('on_the_way');
    await startJob.execute(operator, B1, { version: 2 });
    sources.required.set(ORG, true);
    expect(await codeOf(work.addPhoto(operator, B1, { mediaId: M(0) }))).toBe('PHOTOS_OFF');
    expect((await work.forTeam(operator, B1)).photosRequired).toBe(false);
  });
});

describe('JobEvidenceUseCase', () => {
  beforeEach(() => setStatus('on_progress'));

  it('the member on the job adds photos (in order) under the booking’s lock, and the activity event goes out', async () => {
    now = at(10);
    await work.addPhoto(operator, B1, { mediaId: M(0) });
    now = at(11);
    const view = await work.addPhoto(operator, B1, { mediaId: M(1) });
    expect(view).toMatchObject({ bookingId: B1, photosRequired: true, note: null, editable: true });
    expect(view.photos.map((p) => [p.id, p.addedAt])).toEqual([
      [M(0), at(10).toISOString()],
      [M(1), at(11).toISOString()],
    ]);
    expect(evidence.locks).toEqual([B1, B1]);
    expect(evidence.events.map((e) => e.payload)).toEqual([
      { bookingId: B1, orgId: ORG, mediaId: M(0), actorId: OP_USER },
      { bookingId: B1, orgId: ORG, mediaId: M(1), actorId: OP_USER },
    ]);
  });

  it('adding the same photo again changes nothing', async () => {
    await work.addPhoto(operator, B1, { mediaId: M(0) });
    expect((await work.addPhoto(operator, B1, { mediaId: M(0) })).photos).toHaveLength(1);
    expect(evidence.events).toHaveLength(1);
  });

  it('refuses an 11th photo, a file that isn’t theirs, and photos where the category has them off', async () => {
    for (let i = 0; i < 10; i++) await work.addPhoto(operator, B1, { mediaId: M(i) });
    expect(await codeOf(work.addPhoto(operator, B1, { mediaId: M(10) }))).toBe('TOO_MANY_PHOTOS');
    await work.removePhoto(operator, B1, M(9));
    sources.uploads.set(M(11), OTHER_OP);
    expect(await codeOf(work.addPhoto(operator, B1, { mediaId: M(11) }))).toBe('INVALID_PHOTO');
    sources.required.set(ORG, false);
    expect(await codeOf(work.addPhoto(operator, B1, { mediaId: M(10) }))).toBe('PHOTOS_OFF');
  });

  it('only the member on the job changes it, and only while On progress', async () => {
    for (const who of [admin, as(OTHER_OP)]) {
      expect(await codeOf(work.addPhoto(who, B1, { mediaId: M(0) }))).toBe('ForbiddenError');
      expect(await codeOf(work.setNote(who, B1, { note: 'x' }))).toBe('ForbiddenError');
    }
    expect(await codeOf(work.addPhoto(as(OP_USER, 'operator', OTHER_ORG), B1, { mediaId: M(0) }))).toBe('NotFoundError');
    await work.addPhoto(operator, B1, { mediaId: M(0) });
    setStatus('finished');
    expect(await codeOf(work.addPhoto(operator, B1, { mediaId: M(1) }))).toBe('EVIDENCE_LOCKED');
    expect(await codeOf(work.removePhoto(operator, B1, M(0)))).toBe('EVIDENCE_LOCKED');
    expect(await codeOf(work.setNote(operator, B1, { note: 'x' }))).toBe('EVIDENCE_LOCKED');
  });

  it('removing a photo deletes its file; one not on the job is not found', async () => {
    await work.addPhoto(operator, B1, { mediaId: M(0) });
    expect((await work.removePhoto(operator, B1, M(0))).photos).toEqual([]);
    expect(sources.removed).toEqual([M(0)]);
    expect(await codeOf(work.removePhoto(operator, B1, M(0)))).toBe('NotFoundError');
  });

  it('the note is set and cleared', async () => {
    expect((await work.setNote(operator, B1, { note: 'Cleaned both units' })).note).toBe('Cleaned both units');
    expect(evidence.notes.get(B1)).toMatchObject({ by: OP_USER });
    expect((await work.setNote(operator, B1, { note: null })).note).toBeNull();
  });

  it('the team reads it any time (Owner and Admins, the member on the job); other operators do not', async () => {
    await work.addPhoto(operator, B1, { mediaId: M(0) });
    expect((await work.forTeam(admin, B1)).photos).toHaveLength(1);
    expect((await work.forTeam(operator, B1)).editable).toBe(true);
    expect(await codeOf(work.forTeam(as(OTHER_OP), B1))).toBe('NotFoundError');
    expect(await codeOf(work.forTeam(as(ADMIN_USER, 'admin', OTHER_ORG), B1))).toBe('NotFoundError');
  });

  it('the customer sees it only from Finished on', async () => {
    await work.addPhoto(operator, B1, { mediaId: M(0) });
    expect(await codeOf(work.forCustomer(customer, B1))).toBe('NotFoundError');
    setStatus('finished');
    expect(await work.forCustomer(customer, B1)).toMatchObject({ editable: false, photos: [{ id: M(0) }] });
    expect(await codeOf(work.forCustomer({ ...customer, userId: OTHER_OP }, B1))).toBe('NotFoundError');
  });
});

describe('FinishJobUseCase (On progress → Finished, 9.1)', () => {
  let issued: FinishingJob[];
  const issue = async (job: FinishingJob) => {
    issued.push(job);
  };
  const photo = () => evidence.rows.set(B1, [{ mediaId: M(0), addedBy: OP_USER, addedAt: at(10) }]);

  beforeEach(() => {
    setStatus('on_progress');
    issued = [];
    now = at(70);
  });

  it('the member on the job finishes it with a photo; the invoice is issued from the booking in the same unit of work', async () => {
    photo();
    expect(await finishJob.execute(operator, B1, { version: 2 }, issue)).toEqual({ id: B1, status: 'finished', version: 3, operatorMemberId: OP_MEMBER });
    expect(bookings.announced.at(-1)).toMatchObject({ type: 'BookingStatusChanged', payload: { from: 'on_progress', to: 'finished', actorId: OP_USER, actorRole: 'operator' } });
    expect(issued).toEqual([
      { bookingId: B1, orgId: ORG, customerId: CUSTOMER, type: 'standard', services: [{ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 1, unitPrice: 150_000 }], adminFee: { amount: 5_000, waived: true }, quoteLines: null, depositPaid: 0, by: OP_USER, role: 'operator', now: at(70) },
    ]);
    expect(evidence.locks).toEqual([B1]);
  });

  it('the Owner or an Admin finishes it too, without being on the job', async () => {
    photo();
    await finishJob.execute(admin, B1, { version: 2 }, issue);
    expect(issued[0]).toMatchObject({ by: ADMIN_USER, role: 'admin' });
  });

  it('no photo: refused where the category requires them, allowed where photos are off', async () => {
    expect(await codeOf(finishJob.execute(operator, B1, { version: 2 }, issue))).toBe('EVIDENCE_REQUIRED');
    expect(issued).toEqual([]);
    sources.required.set(ORG, false);
    expect((await finishJob.execute(operator, B1, { version: 2 }, issue)).status).toBe('finished');
  });

  it('another operator can’t; not before On progress; an old screen is a conflict; another business sees nothing', async () => {
    photo();
    expect(await codeOf(finishJob.execute(as(OTHER_OP), B1, { version: 2 }, issue))).toBe('ForbiddenError');
    expect(await codeOf(finishJob.execute(operator, B1, { version: 1 }, issue))).toBe('ConflictError');
    expect(await codeOf(finishJob.execute(as(OP_USER, 'operator', OTHER_ORG), B1, { version: 2 }, issue))).toBe('NotFoundError');
    expect(issued).toEqual([]);
    setStatus('finished');
    expect(await codeOf(finishJob.execute(operator, B1, { version: 3 }, issue))).toBe('INVALID_TRANSITION');
  });

  it('the evidence locks from Finished', async () => {
    photo();
    await finishJob.execute(operator, B1, { version: 2 }, issue);
    expect(await codeOf(work.addPhoto(operator, B1, { mediaId: M(1) }))).toBe('EVIDENCE_LOCKED');
  });
});

describe('CompleteJobUseCase (Finished → Completed once paid, 9.2)', () => {
  let recorded: number;
  const record = async () => {
    recorded++;
  };

  beforeEach(() => {
    setStatus('finished');
    recorded = 0;
    now = at(120);
  });

  it('a proof by the Owner or an Admin: Completed, and billing records the payment in the same unit of work', async () => {
    expect(await completeJob.execute(admin, B1, 'proof', record)).toEqual({ id: B1, status: 'completed', version: 3, operatorMemberId: OP_MEMBER });
    expect(bookings.announced.at(-1)).toMatchObject({ type: 'BookingStatusChanged', payload: { from: 'finished', to: 'completed', actorId: ADMIN_USER, actorRole: 'admin' } });
    expect(recorded).toBe(1);
  });

  it('cash by the member who did the job only', async () => {
    expect(await codeOf(completeJob.execute(admin, B1, 'cash', record))).toBe('ForbiddenError');
    expect(await codeOf(completeJob.execute(as(OTHER_OP), B1, 'cash', record))).toBe('ForbiddenError');
    expect((await completeJob.execute(operator, B1, 'cash', record)).status).toBe('completed');
    expect(recorded).toBe(1);
  });

  it('not before Finished, never twice; another business sees nothing; nothing is recorded on a refusal', async () => {
    expect(await codeOf(completeJob.execute(as(ADMIN_USER, 'admin', OTHER_ORG), B1, 'proof', record))).toBe('NotFoundError');
    await completeJob.execute(admin, B1, 'proof', record);
    expect(await codeOf(completeJob.execute(admin, B1, 'proof', record))).toBe('INVALID_TRANSITION');
    expect(recorded).toBe(1);
  });
});

describe('A quote job with its person in charge (12.4)', () => {
  /** B1 as a quote job On progress, its days 21 and 22 Dec. */
  const quoteJob = (lines: { description: string; qty: number; unitPrice: number }[] = [], deposit: BookingProps['deposit'] = null) => {
    const p = bookings.rows.get(B1)!.snapshot();
    const quote = { revision: 1, lines, schedule: [{ date: '2026-12-21', start: '08:00', end: '17:00' }, { date: '2026-12-22', start: '08:00', end: '17:00' }], deposit: null, terms: { template: 'standard', body: 'x' }, expiresAt: at(-60), sentAt: at(-120) };
    bookings.rows.set(B1, Booking.restore({ ...p, type: 'quote', status: 'on_progress', version: 3, deposit, quote: quote as unknown as BookingProps['quote'] }));
    sources.required.set(ORG, false);
  };

  it('the PIC finishes it from its last day’s 00:00 on the business’s calendar, not before (FINISH_TOO_EARLY)', async () => {
    quoteJob();
    providers.summaries.set(ORG, { name: 'Sejuk', timeZone: 'Asia/Makassar' });
    const lastDay = new Date('2026-12-21T16:00:00Z'); // 22 Dec 00:00 WITA
    now = new Date(lastDay.getTime() - 1);
    expect(await codeOf(finishJob.execute(operator, B1, { version: 3 }, async () => {}))).toBe('FINISH_TOO_EARLY');
    now = lastDay;
    expect(await finishJob.execute(operator, B1, { version: 3 }, async () => {})).toMatchObject({ status: 'finished' });
  });

  it('the invoice starts from the quote’s lines and keeps the deposit paid (12.5)', async () => {
    const lines = [{ description: 'Stage setup', qty: 1, unitPrice: 400_000 }, { description: 'Sound', qty: 2, unitPrice: 50_000 }];
    quoteJob(lines, { amount: 150_000, dueBy: at(-200), latest: at(-100), proofAt: at(-210), paidAt: at(-205) });
    now = new Date('2026-12-22T00:00:00Z');
    const got: unknown[] = [];
    await finishJob.execute(operator, B1, { version: 3 }, async (job) => void got.push(job));
    expect(got).toMatchObject([{ type: 'quote', quoteLines: lines, depositPaid: 150_000 }]);
  });

  it('a deposit that was never paid counts as none', async () => {
    quoteJob([{ description: 'Stage setup', qty: 1, unitPrice: 400_000 }], { amount: 150_000, dueBy: at(-200), latest: at(-100), proofAt: null, paidAt: null });
    now = new Date('2026-12-22T00:00:00Z');
    const got: unknown[] = [];
    await finishJob.execute(operator, B1, { version: 3 }, async (job) => void got.push(job));
    expect(got).toMatchObject([{ depositPaid: 0 }]);
  });
});
