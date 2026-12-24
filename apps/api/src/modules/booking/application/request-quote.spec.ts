import { beforeEach, describe, expect, it } from 'vitest';
import type { CreateQuoteRequest, EditQuoteBriefRequest } from '@sernus/contracts';
import {
  aService,
  FakeBookingBriefFiles,
  FakeBookingCustomers,
  FakeBookingProviders,
  FakeBookingServices,
  FakeReferenceCounter,
  InMemoryBookings,
  waivedFee,
} from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { ConflictError, ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { BookingStore } from './booking-store.js';
import { EditQuoteBriefUseCase, RequestQuoteUseCase } from './request-quote.use-case.js';

let now = new Date('2026-12-13T03:00:00Z'); // 10:00 WIB, Sunday 13 December
const customer = { userId: '0190a000-0000-7000-8000-000000000c01', kind: 'customer' as const, sessionId: 's1' };
const otherCustomer = { ...customer, userId: '0190a000-0000-7000-8000-000000000c02' };
const ORG = aService().orgId;
const CATEGORY = '0190a000-0000-7000-8000-0000000000c1';
const SAVED = '0190a000-0000-7000-8000-0000000000e1';
const FILE1 = '0190a000-0000-7000-8000-0000000000f1';
const FILE2 = '0190a000-0000-7000-8000-0000000000f2';
const FILE3 = '0190a000-0000-7000-8000-0000000000f3';
const quoteService = aService({ id: '0190a000-0000-7000-8000-0000000000d2', type: 'quote', title: 'New building AC setup', unitPrice: null, minimumNoticeDays: 7 });

let bookings: InMemoryBookings;
let services: FakeBookingServices;
let providers: FakeBookingProviders;
let customers: FakeBookingCustomers;
let files: FakeBookingBriefFiles;
let uow: FakeUnitOfWork;
let requestQuote: RequestQuoteUseCase;
let editBrief: EditQuoteBriefUseCase;

beforeEach(() => {
  now = new Date('2026-12-13T03:00:00Z');
  bookings = new InMemoryBookings();
  services = new FakeBookingServices();
  for (const s of [aService(), quoteService]) services.services.set(s.id, s);
  services.briefFields.set(CATEGORY, [
    { key: 'units', type: 'number', label: { en: 'Number of units' }, required: true, min: 1 },
    { key: 'building', type: 'text', label: { en: 'Building type' }, required: false },
  ]);
  providers = new FakeBookingProviders();
  customers = new FakeBookingCustomers();
  customers.addresses.set(SAVED, { userId: customer.userId, address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 });
  files = new FakeBookingBriefFiles();
  for (const f of [FILE1, FILE2, FILE3]) files.ok.add(f);
  uow = new FakeUnitOfWork();
  const clock = { now: () => now };
  const store = new BookingStore(bookings, waivedFee, new FakeReferenceCounter(), { namesOf: async () => new Map() }, uow);
  requestQuote = new RequestQuoteUseCase(store, bookings, services, providers, customers, files, uow, clock);
  editBrief = new EditQuoteBriefUseCase(store, services, providers, customers, files, uow, clock);
});

const request = (o: Partial<CreateQuoteRequest> = {}): CreateQuoteRequest => ({
  providerId: ORG,
  serviceId: quoteService.id,
  startDate: '2026-12-21',
  days: 2,
  address: { savedAddressId: SAVED },
  budget: { min: 5_000_000, max: 10_000_000 },
  notes: 'Three floors, 12 units',
  answers: { units: 12, building: '  Shophouse ' },
  fileIds: [FILE1],
  ...o,
});

const custom = (o: Partial<CreateQuoteRequest> = {}) => {
  const { serviceId: _serviceId, ...rest } = request({ projectName: 'Warehouse cooling', ...o });
  return rest as CreateQuoteRequest;
};

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof RuleViolationError) return e.code;
    if (e instanceof NotFoundError) return 'NOT_FOUND';
    if (e instanceof ForbiddenError) return e.code;
    if (e instanceof ConflictError) return 'CONFLICT';
    throw e;
  }
  return 'no error';
};

describe('Request a Quote (12.1)', () => {
  it('makes a Quote requested booking for whole days on the provider’s calendar, with the brief, holding no time', async () => {
    const made = await requestQuote.execute(customer, request());
    expect(made).toMatchObject({
      referenceNo: 'SRN-2612-0001',
      type: 'quote',
      status: 'quote_requested',
      providerOrgId: ORG,
      service: { id: quoteService.id, title: 'New building AC setup' },
      total: 0,
      // 21 December 00:00 WIB to the end of 22 December.
      startsAt: '2026-12-20T17:00:00.000Z',
      endsAt: '2026-12-22T17:00:00.000Z',
      allDay: true,
      address: { address: 'Jl. Melati 12, Bekasi', details: null, lat: -6.24, lng: 106.99 },
      notes: 'Three floors, 12 units',
      confirmBy: '2026-12-20T11:00:00.000Z',
      brief: {
        custom: false,
        projectName: null,
        startDate: '2026-12-21',
        days: 2,
        budget: { min: 5_000_000, max: 10_000_000 },
        questions: [
          { key: 'units', type: 'number', label: { en: 'Number of units' } },
          { key: 'building', type: 'text', label: { en: 'Building type' } },
        ],
        answers: { units: 12, building: 'Shophouse' },
        fileIds: [FILE1],
      },
    });
    expect(made).not.toHaveProperty('adminFee');
    expect(files.attached).toEqual([{ mediaId: FILE1, by: customer.userId, bookingId: made.id }]);
    expect(bookings.rows.get(made.id)!.snapshot().listingId).toBe(quoteService.id);
  });

  it('the brief keeps the questions as asked: a later change to the category changes nothing (13.3)', async () => {
    const made = await requestQuote.execute(customer, request());
    services.briefFields.set(CATEGORY, [{ key: 'units', type: 'number', label: { en: 'AC units' }, required: true }]);
    expect(bookings.rows.get(made.id)!.snapshot().brief!.questions.map((q) => q.label.en)).toEqual(['Number of units', 'Building type']);
  });

  it('a custom request has no service: the project name is its title', async () => {
    const made = await requestQuote.execute(customer, custom({ startDate: '2026-12-14', days: 1 }));
    expect(made).toMatchObject({ service: { id: null, title: 'Warehouse cooling' }, brief: { custom: true, projectName: 'Warehouse cooling' } });
  });

  it('uses the provider’s time zone for the dates', async () => {
    providers.timeZone = 'Asia/Jayapura';
    const made = await requestQuote.execute(customer, request());
    expect(made).toMatchObject({ startsAt: '2026-12-20T15:00:00.000Z', endsAt: '2026-12-22T15:00:00.000Z' });
  });

  it('only an active quote service of that provider', async () => {
    expect(await codeOf(requestQuote.execute(customer, request({ serviceId: aService().id })))).toBe('SERVICE_UNAVAILABLE');
    services.services.set(quoteService.id, { ...quoteService, active: false });
    expect(await codeOf(requestQuote.execute(customer, request()))).toBe('SERVICE_UNAVAILABLE');
    services.services.set(quoteService.id, { ...quoteService, orgId: '0190a000-0000-7000-8000-0000000000ab' });
    expect(await codeOf(requestQuote.execute(customer, request()))).toBe('SERVICE_UNAVAILABLE');
    expect(await codeOf(requestQuote.execute(customer, request({ serviceId: '0190a000-0000-7000-8000-0000000000d9' })))).toBe('NOT_FOUND');
  });

  it('a named service’s minimum notice: 7 days from today at the earliest', async () => {
    expect(await codeOf(requestQuote.execute(customer, request({ startDate: '2026-12-19' })))).toBe('QUOTE_DATE_NOT_OFFERED');
    expect(await codeOf(requestQuote.execute(customer, request({ startDate: '2026-12-20' })))).toBe('no error');
  });

  it('the first date at most 180 days after today', async () => {
    expect(await codeOf(requestQuote.execute(customer, custom({ startDate: '2027-06-12' })))).toBe('QUOTE_DATE_NOT_OFFERED');
    expect(await codeOf(requestQuote.execute(customer, custom({ startDate: '2027-06-11' })))).toBe('no error');
  });

  it('the first date more than 6 hours away', async () => {
    expect(await codeOf(requestQuote.execute(customer, custom({ startDate: '2026-12-13' })))).toBe('QUOTE_DATE_NOT_OFFERED');
    now = new Date('2026-12-13T12:00:00Z'); // 19:00 WIB: tomorrow starts in 5 hours
    expect(await codeOf(requestQuote.execute(customer, custom({ startDate: '2026-12-14' })))).toBe('QUOTE_DATE_NOT_OFFERED');
    now = new Date('2026-12-13T10:59:00Z');
    expect(await codeOf(requestQuote.execute(customer, custom({ startDate: '2026-12-14' })))).toBe('no error');
  });

  it('answers must fit the category’s questions', async () => {
    const refused = requestQuote.execute(customer, request({ answers: { units: 0, colour: 'blue' } }));
    await expect(refused).rejects.toMatchObject({ code: 'BRIEF_INVALID', details: { problems: [{ key: 'units', problem: 'too_small' }, { key: 'colour', problem: 'unknown' }] } });
    expect(await codeOf(requestQuote.execute(customer, request({ answers: {} })))).toBe('BRIEF_INVALID');
    providers.categoryId = null;
    expect(await codeOf(requestQuote.execute(customer, request({ answers: {} })))).toBe('no error');
  });

  it('a file that isn’t theirs leaves nothing behind', async () => {
    files.ok.delete(FILE2);
    expect(await codeOf(requestQuote.execute(customer, request({ fileIds: [FILE1, FILE2] })))).toBe('FILE_INVALID');
    expect(bookings.rows.size).toBe(0);
  });

  it('a business whose bookings are paused for an unpaid statement takes no quote request (13.2)', async () => {
    providers.paused = true;
    expect(await codeOf(requestQuote.execute(customer, request()))).toBe('BOOKINGS_PAUSED');
  });

  it('refuses a banned customer, a business that isn’t live, an address it doesn’t serve and a second ongoing service', async () => {
    customers.banned.add(customer.userId);
    expect(await codeOf(requestQuote.execute(customer, request()))).toBe('CUSTOMER_BANNED');
    customers.banned.clear();
    providers.serves = false;
    expect(await codeOf(requestQuote.execute(customer, request()))).toBe('OUT_OF_AREA');
    providers.serves = true;
    providers.live = false;
    expect(await codeOf(requestQuote.execute(customer, request()))).toBe('NOT_FOUND');
    providers.live = true;
    const open = await requestQuote.execute(customer, request());
    await expect(requestQuote.execute(customer, custom())).rejects.toMatchObject({ code: 'ONGOING_SERVICE', details: { bookingId: open.id } });
  });

  it('saves a new address for next time once the request is made', async () => {
    const made = await requestQuote.execute(customer, request({ address: { address: 'Jl. Kenanga 3, Bekasi', lat: -6.25, lng: 107.0, details: 'Gate B', saveAs: { label: 'Site' } } }));
    expect(made).toMatchObject({ address: { address: 'Jl. Kenanga 3, Bekasi', details: 'Gate B' }, addressSaved: true });
    expect(customers.saved).toEqual([{ userId: customer.userId, label: 'Site', address: 'Jl. Kenanga 3, Bekasi' }]);
  });
});

describe('Edit brief (12.1)', () => {
  const edit = (o: Partial<EditQuoteBriefRequest> = {}): EditQuoteBriefRequest => {
    const { providerId: _p, serviceId: _s, projectName: _n, ...brief } = request();
    return { version: 0, ...brief, ...o };
  };

  it('replaces the whole brief while Quote requested: new dates, answers and files (files taken out are deleted)', async () => {
    const made = await requestQuote.execute(customer, request({ fileIds: [FILE1, FILE2] }));
    const edited = await editBrief.execute(customer, made.id, edit({ startDate: '2026-12-24', days: 1, budget: null, notes: null, answers: { units: 14 }, fileIds: [FILE2, FILE3] }));
    expect(edited).toMatchObject({
      status: 'quote_requested',
      startsAt: '2026-12-23T17:00:00.000Z',
      endsAt: '2026-12-24T17:00:00.000Z',
      notes: null,
      confirmBy: '2026-12-23T11:00:00.000Z',
      brief: { startDate: '2026-12-24', days: 1, budget: null, answers: { units: 14 }, fileIds: [FILE2, FILE3] },
    });
    // An edit asks the category's questions as they are now.
    expect(edited.brief!.questions.map((q) => q.key)).toEqual(['units', 'building']);
    expect(bookings.rows.get(made.id)!.snapshot().version).toBe(1);
    expect(files.attached.map((a) => a.mediaId)).toEqual([FILE1, FILE2, FILE3]);
    expect(files.removed).toEqual([FILE1]);
  });

  it('a custom request can be renamed; a named service’s can’t', async () => {
    const named = await requestQuote.execute(customer, request());
    expect(await codeOf(editBrief.execute(customer, named.id, edit({ projectName: 'Mine' })))).toBe('PROJECT_NAME_NOT_ALLOWED');
    bookings.rows.clear();
    const made = await requestQuote.execute(customer, custom());
    expect(await editBrief.execute(customer, made.id, edit({ projectName: 'Warehouse cooling, phase 2' }))).toMatchObject({ service: { title: 'Warehouse cooling, phase 2' }, brief: { projectName: 'Warehouse cooling, phase 2' } });
    expect(await editBrief.execute(customer, made.id, edit({ version: 1 }))).toMatchObject({ brief: { projectName: 'Warehouse cooling, phase 2' } });
  });

  it('the notice and the 180 days apply to new dates only', async () => {
    const made = await requestQuote.execute(customer, request());
    now = new Date('2026-12-16T03:00:00Z'); // the 21st is now only 5 days away
    expect(await codeOf(editBrief.execute(customer, made.id, edit({ notes: 'Four floors' })))).toBe('no error');
    expect(await codeOf(editBrief.execute(customer, made.id, edit({ version: 1, startDate: '2026-12-22' })))).toBe('QUOTE_DATE_NOT_OFFERED');
    expect(await codeOf(editBrief.execute(customer, made.id, edit({ version: 1, startDate: '2027-06-15' })))).toBe('QUOTE_DATE_NOT_OFFERED');
  });

  it('only their own request, the version they saw, valid answers and files', async () => {
    const made = await requestQuote.execute(customer, request());
    expect(await codeOf(editBrief.execute(otherCustomer, made.id, edit()))).toBe('NOT_FOUND');
    expect(await codeOf(editBrief.execute(customer, made.id, edit({ version: 3 })))).toBe('CONFLICT');
    expect(await codeOf(editBrief.execute(customer, made.id, edit({ answers: {} })))).toBe('BRIEF_INVALID');
    files.ok.delete(FILE3);
    expect(await codeOf(editBrief.execute(customer, made.id, edit({ fileIds: [FILE3] })))).toBe('FILE_INVALID');
    expect(files.removed).toEqual([]);
    expect(bookings.rows.get(made.id)!.snapshot().version).toBe(0);
  });

  it('locked once the request was answered', async () => {
    const made = await requestQuote.execute(customer, request());
    const b = bookings.rows.get(made.id)!;
    b.cancel({ actor: { kind: 'customer', userId: customer.userId }, now, reason: { code: 'changed_plans' } });
    await bookings.save(b);
    expect(await codeOf(editBrief.execute(customer, made.id, edit({ version: 1 })))).toBe('BRIEF_LOCKED');
  });
});
