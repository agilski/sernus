import { FakeReviewFacts } from '../../../../test/fakes/reviews.fakes.js';
import type { OngoingService, ProviderOrgStatus, PublicListing } from '@sernus/contracts';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { NotFoundError } from '../../../shared/domain/errors.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { FakeCatalog, FakeCustomers, FakeProviderMedia, InMemoryProviderOrgs, InMemoryProviderSearch } from '../../../../test/fakes/providers.fakes.js';
import { InMemoryScheduleSource, InMemorySlotHolds, NoCommitments } from '../../../../test/fakes/scheduling.fakes.js';
import { AvailabilityService } from '../../scheduling/application/availability.service.js';
import { ScheduleSources } from '../../scheduling/application/ports/schedule-source.js';
import type { WeeklyHours } from '../../scheduling/domain/availability.js';
import { ProviderOrg } from '../domain/provider-org.js';
import {
  GetAvailabilityUseCase,
  GetPublicProfileUseCase,
  ListSavedProvidersUseCase,
  SaveProviderUseCase,
  SearchProvidersUseCase,
  SuggestProvidersUseCase,
} from './discovery.use-case.js';

/** Friday 2026-12-11, 10:00 in Jakarta: the first bookable slot today is 12:00 (2 hours' notice). */
const T0 = new Date('2026-12-11T03:00:00.000Z');
const hours = (opens: number, closes: number, weekdays = [1, 2, 3, 4, 5, 6, 7]): WeeklyHours[] =>
  weekdays.map((weekday) => ({ weekday, opensMinute: opens * 60, closesMinute: closes * 60 }));
/** A local Jakarta time on a date, as the API's UTC timestamp. */
const wib = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).toISOString();
const id = (n: number) => `0193a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const AC = id(501);
const MASSAGE = id(502);
const BEKASI = id(601);
const JAKARTA = id(602);
const ana: AuthUser = { userId: id(901), kind: 'customer', sessionId: 's1' };
const budi: AuthUser = { userId: id(902), kind: 'customer', sessionId: 's2' };
const staff: AuthUser = { userId: id(903), kind: 'staff', sessionId: 's3' };
const HOME = id(701);
/** Ana's home in Bekasi; Budi has no addresses. */
const home = { label: 'Home', lat: -6.2383, lng: 106.9756 };

let listingN = 0;
const ac = (title: string): PublicListing => ({ id: id(300 + (listingN += 1)), serviceType: 'standard', title, description: null, price: 150_000, duration: { kind: 'hours', hours: 1 }, maxQuantity: 1 });
const setup = () => {
  const orgs = new InMemoryProviderOrgs();
  const catalog = new FakeCatalog();
  catalog.categoryNames.set(AC, 'AC').set(MASSAGE, 'Massage');
  catalog.boundaries.push({ areaId: BEKASI, contains: (lat) => lat < -6.2 });
  const media = new FakeProviderMedia();
  const customers = new FakeCustomers();
  customers.addresses.set(`${ana.userId}:${HOME}`, home);
  const search = new InMemoryProviderSearch(orgs);
  const clock = new FakeClock(T0);
  const schedules = new InMemoryScheduleSource();
  const sources = new ScheduleSources();
  sources.use(schedules);
  const availability = new AvailabilityService(sources, new NoCommitments(), new InMemorySlotHolds(), clock);

  let n = 0;
  /**
   * A business with this name, category, base and served areas. Open 08:00–17:00 every day with
   * one member who takes jobs, unless `hours` or `jobTakers` say otherwise.
   */
  const business = (
    name: string,
    opts: { category?: string; lat?: number; lng?: number; areas?: string[]; status?: ProviderOrgStatus; hours?: WeeklyHours[]; jobTakers?: number; bookingsPaused?: boolean } = {},
  ) => {
    n += 1;
    const { org } = ProviderOrg.start({ orgId: id(n), memberId: id(100 + n), userId: id(200 + n), now: T0 });
    schedules.businesses.set(org.id, {
      orgId: org.id,
      timeZone: 'Asia/Jakarta',
      hours: opts.hours ?? hours(8, 17),
      jobTakers: Array.from({ length: opts.jobTakers ?? 1 }, (_, i) => id(1000 + n * 10 + i)),
    });
    orgs.orgs.set(
      org.id,
      ProviderOrg.restore({
        ...org.snapshot(),
        name,
        status: opts.status ?? 'live',
        categoryId: opts.category ?? AC,
        location: { address: `Jl. ${name}`, lat: opts.lat ?? -6.24, lng: opts.lng ?? 106.98 },
        areaIds: opts.areas ?? [BEKASI],
        bookingsPaused: opts.bookingsPaused ?? false,
      }),
    );
    return org.id;
  };

  const ongoing = new Map<string, OngoingService>();
  const reviews = new FakeReviewFacts();
  const jobsDone = new Map<string, number>();
  const bookingFacts = {
    ongoingWith: async (c: string, o: string) => ongoing.get(`${c}:${o}`) ?? null,
    hasOngoing: async () => false,
    serviceInUse: async () => false,
    awaitingAnswer: async () => [],
    completedCount: async (o: string) => jobsDone.get(o) ?? 0,
  };
  const trips = new Map<string, { trips: number; onTime: number }>();
  const tripFacts = { arrivalsOf: async (o: string) => trips.get(o) ?? { trips: 0, onTime: 0 } };

  return {
    orgs,
    catalog,
    media,
    customers,
    ongoing,
    reviews,
    jobsDone,
    trips,
    business,
    schedules,
    search: new SearchProvidersUseCase(search, catalog, media, customers, availability, reviews),
    profile: new GetPublicProfileUseCase(orgs, search, catalog, media, customers, availability, bookingFacts, reviews, tripFacts),
    availability: new GetAvailabilityUseCase(orgs, availability),
    suggest: new SuggestProvidersUseCase(search, catalog),
    save: new SaveProviderUseCase(orgs, customers),
    saved: new ListSavedProvidersUseCase(search, catalog, media, customers, availability, reviews),
    clock,
  };
};

const names = (r: { items: { name: string }[] }) => r.items.map((c) => c.name);

describe('Provider search (roadmap 4.1, DS-01 … DS-04)', () => {
  it('lists live providers only, A–Z by name without an address', async () => {
    const s = setup();
    s.business('Zeta AC');
    s.business('Alpha AC');
    for (const status of ['draft', 'in_review', 'changes_requested', 'rejected', 'suspended'] as const) s.business(`Hidden ${status}`, { status });
    expect(await s.search.execute(null, { areaIds: [], page: 1 })).toMatchObject({ page: 1, hasMore: false });
    expect(names(await s.search.execute(null, { areaIds: [], page: 1 }))).toEqual(['Alpha AC', 'Zeta AC']);
  });

  it('filters by category and by served city', async () => {
    const s = setup();
    s.business('Cool AC');
    s.business('Calm Massage', { category: MASSAGE });
    s.business('Jakarta AC', { areas: [JAKARTA] });
    expect(names(await s.search.execute(null, { categoryId: MASSAGE, areaIds: [], page: 1 }))).toEqual(['Calm Massage']);
    expect(names(await s.search.execute(null, { areaIds: [JAKARTA], page: 1 }))).toEqual(['Jakarta AC']);
    expect(names(await s.search.execute(null, { areaIds: [JAKARTA, BEKASI], page: 1 }))).toEqual(['Calm Massage', 'Cool AC', 'Jakarta AC']);
  });

  it('ignores a city Sernus hid as a filter: alone it matches nobody (13.3)', async () => {
    const s = setup();
    s.business('Cool AC');
    s.business('Jakarta AC', { areas: [JAKARTA] });
    s.catalog.hiddenAreaIds.add(JAKARTA);
    expect(names(await s.search.execute(null, { areaIds: [JAKARTA], page: 1 }))).toEqual([]);
    expect(names(await s.search.execute(null, { areaIds: [JAKARTA, BEKASI], page: 1 }))).toEqual(['Cool AC']);
    expect(names(await s.search.execute(null, { areaIds: [], page: 1 }))).toEqual(['Cool AC', 'Jakarta AC']);
  });

  it('matches the text against provider names, service titles and category names', async () => {
    const s = setup();
    s.business('Jaya Teknik');
    const cleaner = s.business('Bersih Abadi');
    s.catalog.publicListings.set(cleaner, [ac('Deep cleaning')]);
    s.business('Calm Hands', { category: MASSAGE });
    expect(names(await s.search.execute(null, { q: 'jaya', areaIds: [], page: 1 }))).toEqual(['Jaya Teknik']);
    expect(names(await s.search.execute(null, { q: 'CLEAN', areaIds: [], page: 1 }))).toEqual(['Bersih Abadi']);
    expect(names(await s.search.execute(null, { q: 'massa', areaIds: [], page: 1 }))).toEqual(['Calm Hands']);
    expect(names(await s.search.execute(null, { q: 'nothing like it', areaIds: [], page: 1 }))).toEqual([]);
  });

  it('with a saved address: nearest first, with the distance in metres', async () => {
    const s = setup();
    s.business('Far AC', { lat: -6.30, lng: 106.98 });
    s.business('Near AC', { lat: -6.2383, lng: 106.9766 });
    const result = await s.search.execute(ana, { areaIds: [], addressId: HOME, page: 1 });
    expect(result.items.map((c) => c.name)).toEqual(['Near AC', 'Far AC']);
    const [near, far] = result.items.map((c) => c.distanceMeters!);
    expect([Number.isInteger(near), Math.abs(near! - 110) < 5, Math.abs(far! - 6860) < 30]).toEqual([true, true, true]);
    const guest = await s.search.execute(null, { areaIds: [], page: 1 });
    expect(guest.items.map((c) => c.distanceMeters)).toEqual([null, null]);
  });

  it("refuses an address that isn't the customer's own (404)", async () => {
    const s = setup();
    for (const viewer of [budi, staff, null]) {
      await expect(s.search.execute(viewer, { areaIds: [], addressId: HOME, page: 1 })).rejects.toBeInstanceOf(NotFoundError);
    }
  });

  it('pages 20 at a time', async () => {
    const s = setup();
    for (let i = 0; i < 21; i += 1) s.business(`AC ${String(i).padStart(2, '0')}`);
    const first = await s.search.execute(null, { areaIds: [], page: 1 });
    expect([first.items.length, first.hasMore]).toEqual([20, true]);
    const second = await s.search.execute(null, { areaIds: [], page: 2 });
    expect([names(second), second.hasMore]).toEqual([['AC 20'], false]);
  });

  it('cards carry the first gallery photo, the service types, a rating placeholder and the heart', async () => {
    const s = setup();
    const org = s.business('Cool AC');
    s.orgs.orgs.set(org, ProviderOrg.restore({ ...s.orgs.orgs.get(org)!.snapshot(), photos: { profileMediaId: id(802), galleryMediaIds: [id(801), id(803)] } }));
    s.media.publicFiles.add(id(801));
    s.catalog.publicListings.set(org, [ac('AC cleaning'), { ...ac('AC install'), serviceType: 'quote', priceFrom: null, minimumNoticeDays: 1, deposit: null } as PublicListing]);
    await s.customers.saveProvider(ana.userId, org);

    const [card] = (await s.search.execute(ana, { areaIds: [], page: 1 })).items;
    expect(card).toEqual({
      id: org,
      name: 'Cool AC',
      categoryId: AC,
      areaIds: [BEKASI],
      leadPhoto: { id: id(801), url: `https://files.test/${id(801)}`, thumbnailUrl: `https://files.test/${id(801)}/thumb` },
      profilePhoto: null,
      photoUrlsExpireAt: '2026-12-11T04:00:00.000Z',
      serviceTypes: ['standard', 'quote'],
      fromPrice: 150_000,
      distanceMeters: null,
      timeZone: 'Asia/Jakarta',
      rating: { average: null, count: 0 },
      saved: true,
      available: true,
      nextFreeSlot: wib('2026-12-11', '12:00'),
      // Today 12:00–16:00, then 9 a day for 6 days.
      freeInWindow: { count: 5 + 6 * 9, first: wib('2026-12-11', '12:00') },
    });
    expect((await s.search.execute(budi, { areaIds: [], page: 1 })).items[0]?.saved).toBe(false);
    expect((await s.search.execute(null, { areaIds: [], page: 1 })).items[0]?.saved).toBe(false);
  });

  it('cards show the rating from visible reviews once there is one (11.1)', async () => {
    const s = setup();
    const rated = s.business('Rated AC');
    s.business('New AC');
    s.reviews.ratings.set(rated, { average: 4.5, count: 2 });
    const items = (await s.search.execute(null, { areaIds: [], page: 1 })).items;
    expect(Object.fromEntries(items.map((c) => [c.name, c.rating]))).toEqual({ 'New AC': { average: null, count: 0 }, 'Rated AC': { average: 4.5, count: 2 } });
    await s.customers.saveProvider(ana.userId, rated);
    expect((await s.saved.execute(ana, {}))[0]?.rating).toEqual({ average: 4.5, count: 2 });
  });
});

describe('Availability on search (roadmap 5.1)', () => {
  const standard = (s: ReturnType<typeof setup>, org: string) => s.catalog.publicListings.set(org, [ac('AC cleaning')]);

  it('demotes, never hides: free first, then quote-only, then full; quote-only cards carry no slots', async () => {
    const s = setup();
    standard(s, s.business('Alpha Full', { jobTakers: 0 }));
    s.catalog.publicListings.set(s.business('Beta Quote'), [{ ...ac('AC install'), serviceType: 'quote', priceFrom: null, minimumNoticeDays: 1, deposit: null } as PublicListing]);
    standard(s, s.business('Gamma Free'));
    const { items } = await s.search.execute(null, { areaIds: [], page: 1 });
    expect(items.map((c) => [c.name, c.available, c.nextFreeSlot, c.freeInWindow])).toEqual([
      ['Gamma Free', true, wib('2026-12-11', '12:00'), { count: 59, first: wib('2026-12-11', '12:00') }],
      ['Beta Quote', false, null, null],
      ['Alpha Full', false, null, { count: 0, first: null }],
    ]);
  });

  it('a picked date and time of day: counts that day; earliest first unless sorted by relevance', async () => {
    const s = setup();
    standard(s, s.business('Alpha Late', { hours: hours(14, 17) }));
    standard(s, s.business('Beta Early'));
    const monday = '2026-12-14';
    const afternoon = await s.search.execute(null, { areaIds: [], when: monday, timeOfDay: 'afternoon', page: 1 });
    expect(afternoon.items.map((c) => [c.name, c.freeInWindow])).toEqual([
      ['Beta Early', { count: 5, first: wib(monday, '12:00') }],
      ['Alpha Late', { count: 3, first: wib(monday, '14:00') }],
    ]);
    expect(names(await s.search.execute(null, { areaIds: [], when: monday, timeOfDay: 'afternoon', sort: 'relevance', page: 1 }))).toEqual(['Alpha Late', 'Beta Early']);
    const morning = await s.search.execute(null, { areaIds: [], when: monday, timeOfDay: 'morning', page: 1 });
    expect(morning.items.map((c) => [c.name, c.available, c.freeInWindow?.count])).toEqual([
      ['Beta Early', true, 4],
      ['Alpha Late', false, 0],
    ]);
  });

  it('a closed date makes a provider full that day; still listed', async () => {
    const s = setup();
    const closed = s.business('Alpha Holiday');
    standard(s, closed);
    standard(s, s.business('Beta Open'));
    s.schedules.closed.push({ orgId: closed, date: '2026-12-12', reason: null });
    const { items } = await s.search.execute(null, { areaIds: [], when: 'tomorrow', page: 1 });
    expect(items.map((c) => [c.name, c.available])).toEqual([
      ['Beta Open', true],
      ['Alpha Holiday', false],
    ]);
  });

  it('pages after ordering by availability', async () => {
    const s = setup();
    for (let i = 0; i < 20; i += 1) standard(s, s.business(`A full ${String(i).padStart(2, '0')}`, { jobTakers: 0 }));
    standard(s, s.business('Z free'));
    const first = await s.search.execute(null, { areaIds: [], page: 1 });
    expect([first.items[0]?.name, first.items.length, first.hasMore]).toEqual(['Z free', 20, true]);
    expect(names(await s.search.execute(null, { areaIds: [], page: 2 }))).toEqual(['A full 19']);
  });

  it('saved providers carry availability too', async () => {
    const s = setup();
    const org = s.business('Cool AC');
    standard(s, org);
    await s.customers.saveProvider(ana.userId, org);
    expect((await s.saved.execute(ana, {}))[0]).toMatchObject({ available: true, nextFreeSlot: wib('2026-12-11', '12:00') });
  });
});

describe('Card price, rating and price sorts, distance filter and count (roadmap 15.2)', () => {
  const priced = (s: ReturnType<typeof setup>, org: string, ...prices: number[]) =>
    s.catalog.publicListings.set(org, prices.map((price) => ({ ...ac('AC cleaning'), price })));
  const quoteOnly = (s: ReturnType<typeof setup>, org: string) =>
    s.catalog.publicListings.set(org, [{ ...ac('AC install'), serviceType: 'quote', priceFrom: null, minimumNoticeDays: 1, deposit: null } as PublicListing]);

  it('a card says the lowest Book now price; quote-only providers have none', async () => {
    const s = setup();
    priced(s, s.business('Alpha AC'), 280_000, 150_000);
    quoteOnly(s, s.business('Beta Quote'));
    const { items } = await s.search.execute(null, { areaIds: [], page: 1 });
    expect(items.map((c) => [c.name, c.fromPrice])).toEqual([
      ['Alpha AC', 150_000],
      ['Beta Quote', null],
    ]);
  });

  it('counts every match, not just the page', async () => {
    const s = setup();
    for (let i = 0; i < 23; i += 1) s.business(`AC ${String(i).padStart(2, '0')}`);
    const first = await s.search.execute(null, { areaIds: [], page: 1 });
    expect([first.items.length, first.total]).toEqual([20, 23]);
    expect((await s.search.execute(null, { areaIds: [], page: 2 })).total).toBe(23);
  });

  it('highest rating first (unrated last), still after availability: free, quote-only, full', async () => {
    const s = setup();
    const unrated = s.business('Alpha New');
    const good = s.business('Beta Good');
    const best = s.business('Gamma Best');
    const fullBest = s.business('Delta Full', { jobTakers: 0 });
    for (const org of [unrated, good, best, fullBest]) priced(s, org, 150_000);
    s.reviews.ratings.set(good, { average: 4.5, count: 10 }).set(best, { average: 4.9, count: 3 }).set(fullBest, { average: 5, count: 8 });
    const { items } = await s.search.execute(null, { areaIds: [], sort: 'rating', page: 1 });
    expect(names({ items })).toEqual(['Gamma Best', 'Beta Good', 'Alpha New', 'Delta Full']);
  });

  it('the same rating: more reviews first', async () => {
    const s = setup();
    const few = s.business('Alpha Few');
    const many = s.business('Beta Many');
    s.reviews.ratings.set(few, { average: 4.8, count: 2 }).set(many, { average: 4.8, count: 20 });
    const { items } = await s.search.execute(null, { areaIds: [], sort: 'rating', page: 1 });
    expect(names({ items })).toEqual(['Beta Many', 'Alpha Few']);
  });

  it('lowest price first within each availability group', async () => {
    const s = setup();
    priced(s, s.business('Alpha Dear'), 300_000);
    priced(s, s.business('Beta Cheap'), 120_000);
    quoteOnly(s, s.business('Gamma Quote'));
    priced(s, s.business('Delta Full Cheapest', { jobTakers: 0 }), 50_000);
    const { items } = await s.search.execute(null, { areaIds: [], sort: 'price', page: 1 });
    expect(names({ items })).toEqual(['Beta Cheap', 'Alpha Dear', 'Gamma Quote', 'Delta Full Cheapest']);
  });

  it('keeps providers within the distance from the picked address; ignored without one', async () => {
    const s = setup();
    s.business('Near AC', { lat: -6.2383, lng: 106.9766 });
    s.business('Far AC', { lat: -6.3, lng: 106.98 });
    const near = await s.search.execute(ana, { areaIds: [], addressId: HOME, maxKm: 5, page: 1 });
    expect([names(near), near.total]).toEqual([['Near AC'], 1]);
    expect(names(await s.search.execute(ana, { areaIds: [], addressId: HOME, maxKm: 10, page: 1 }))).toEqual(['Near AC', 'Far AC']);
    expect(names(await s.search.execute(null, { areaIds: [], maxKm: 5, page: 1 }))).toEqual(['Far AC', 'Near AC']);
  });
});

describe('Availability on the profile and for the booking form (roadmap 5.1)', () => {
  it('the profile shows today’s hours, Open now and the next free slot', async () => {
    const s = setup();
    const open = s.business('Open AC');
    s.catalog.publicListings.set(open, [ac('AC cleaning')]);
    expect(await s.profile.execute(null, open, {})).toMatchObject({
      openToday: { opens: '08:00', closes: '17:00' },
      openNow: true,
      nextFreeSlot: wib('2026-12-11', '12:00'),
    });
    const weekdaysOnly = s.business('Weekend Off', { hours: hours(11, 17, [1, 2, 3, 4]) });
    s.catalog.publicListings.set(weekdaysOnly, [ac('AC cleaning')]);
    expect(await s.profile.execute(null, weekdaysOnly, {})).toMatchObject({ openToday: null, openNow: false, nextFreeSlot: wib('2026-12-14', '11:00') });
  });

  it('free slots by day for a live provider; not found unless live', async () => {
    const s = setup();
    const live = s.business('Live AC');
    const result = await s.availability.execute(live, { days: 2, hours: 1 });
    expect(result.days.map((d) => [d.date, d.slots.length, d.slots[0]?.time])).toEqual([
      ['2026-12-11', 5, '12:00'],
      ['2026-12-12', 9, '08:00'],
    ]);
    const draft = s.business('Draft AC', { status: 'draft' });
    await expect(s.availability.execute(draft, { days: 2, hours: 1 })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('Public provider profile (DS-05, DS-06, DS-08, DS-09)', () => {
  it('shows the rating from visible reviews (11.1)', async () => {
    const s = setup();
    const org = s.business('Cool AC');
    s.reviews.ratings.set(org, { average: 4.8, count: 12 });
    expect((await s.profile.execute(null, org, {})).rating).toEqual({ average: 4.8, count: 12 });
  });

  it('shows a live provider: active services, photos, turned-on links, no rating yet', async () => {
    const s = setup();
    const org = s.business('Cool AC');
    const snapshot = s.orgs.orgs.get(org)!.snapshot();
    s.orgs.orgs.set(
      org,
      ProviderOrg.restore({
        ...snapshot,
        details: 'Since 2019',
        yearsExperience: 5,
        specialties: ['AC servicing', 'Install'],
        photos: { profileMediaId: null, galleryMediaIds: [id(801), id(803), id(804)] },
        links: { website: { value: 'https://cool.id', on: true }, instagram: { value: 'coolac', on: false }, facebook: null, googleMaps: null },
      }),
    );
    s.media.publicFiles.add(id(801)).add(id(803));
    const service = ac('AC cleaning');
    s.catalog.publicListings.set(org, [service]);

    expect(await s.profile.execute(null, org, {})).toEqual({
      id: org,
      name: 'Cool AC',
      details: 'Since 2019',
      yearsExperience: 5,
      categoryId: AC,
      areaIds: [BEKASI],
      photos: {
        profile: null,
        gallery: [
          { id: id(801), url: `https://files.test/${id(801)}`, thumbnailUrl: `https://files.test/${id(801)}/thumb` },
          { id: id(803), url: `https://files.test/${id(803)}`, thumbnailUrl: `https://files.test/${id(803)}/thumb` },
        ],
      },
      photoUrlsExpireAt: '2026-12-11T04:00:00.000Z',
      links: { website: 'https://cool.id', instagram: null, facebook: null, googleMaps: null },
      services: [service],
      warranties: [],
      rating: { average: null, count: 0 },
      distanceMeters: null,
      servesAddress: null,
      saved: false,
      ongoing: null,
      teamSize: 0,
      memberSince: null,
      timeZone: 'Asia/Jakarta',
      openToday: { opens: '08:00', closes: '17:00' },
      openNow: true,
      nextFreeSlot: wib('2026-12-11', '12:00'),
      acceptingBookings: true,
      cityAreaId: BEKASI,
      specialties: ['AC servicing', 'Install'],
      jobsDone: 0,
      onTimeRate: null,
    });
  });

  it('counts completed jobs and the on-time rate of trips that reached the job (owner decided 2027-02-13)', async () => {
    const s = setup();
    const org = s.business('Cool AC');
    s.jobsDone.set(org, 340);
    s.trips.set(org, { trips: 3, onTime: 2 });
    expect(await s.profile.execute(null, org, {})).toMatchObject({ jobsDone: 340, onTimeRate: 66 });
    // Rounded down: 100% only when every trip was on time.
    s.trips.set(org, { trips: 200, onTime: 199 });
    expect(await s.profile.execute(null, org, {})).toMatchObject({ onTimeRate: 99 });
    s.trips.set(org, { trips: 4, onTime: 4 });
    expect(await s.profile.execute(null, org, {})).toMatchObject({ onTimeRate: 100 });
    s.trips.set(org, { trips: 200, onTime: 0 });
    expect(await s.profile.execute(null, org, {})).toMatchObject({ onTimeRate: 0 });
  });

  it('names no city when the base pin is outside every city Sernus knows', async () => {
    const s = setup();
    const org = s.business('Far AC', { lat: -6.1 });
    expect(await s.profile.execute(null, org, {})).toMatchObject({ cityAreaId: null });
  });

  it('stays open while bookings are paused for an unpaid statement, saying it takes no bookings (13.2)', async () => {
    const s = setup();
    const org = s.business('Paused AC', { bookingsPaused: true });
    expect(await s.profile.execute(null, org, {})).toMatchObject({ id: org, acceptingBookings: false });
  });

  it('shows the provider’s warranties (11.2)', async () => {
    const s = setup();
    const org = s.business('Cool AC');
    const warranty = { id: id(901), title: '1-year freon warranty', covered: 'Freon leaks', length: { value: 1, unit: 'years' as const }, services: [{ id: id(902), title: 'AC cleaning' }] };
    s.catalog.publicWarranties.set(org, [warranty]);
    expect((await s.profile.execute(null, org, {})).warranties).toEqual([warranty]);
  });

  it('is not found unless live, even by direct link (draft, in review, suspended …)', async () => {
    const s = setup();
    for (const status of ['draft', 'in_review', 'changes_requested', 'rejected', 'suspended'] as const) {
      await expect(s.profile.execute(null, s.business(`Hidden ${status}`, { status }), {})).rejects.toBeInstanceOf(NotFoundError);
    }
    await expect(s.profile.execute(null, id(999), {})).rejects.toBeInstanceOf(NotFoundError);
  });

  it('from an address in a served city: distance, and Book now allowed', async () => {
    const s = setup();
    const org = s.business('Cool AC', { lat: -6.2383, lng: 106.9766 });
    const profile = await s.profile.execute(ana, org, { addressId: HOME });
    expect(profile.servesAddress).toBe(true);
    expect(Math.abs(profile.distanceMeters! - 110)).toBeLessThan(5);
  });

  it('a customer with a service going there gets View booking instead of Book now', async () => {
    const s = setup();
    const org = s.business('Cool AC');
    const going = { bookingId: id(700), type: 'standard' as const, serviceTitle: 'AC cleaning', status: 'booked' as const, scheduledAt: wib('2026-12-14', '10:30'), allDay: false };
    s.ongoing.set(`${ana.userId}:${org}`, going);
    expect((await s.profile.execute(ana, org, {})).ongoing).toEqual(going);
    expect((await s.profile.execute(null, org, {})).ongoing).toBeNull();
    expect((await s.profile.execute(ana, s.business('Other AC'), {})).ongoing).toBeNull();
  });

  it('Provider details: team size counts the members who take jobs, member since is the first approval', async () => {
    const s = setup();
    const org = s.business('Cool AC');
    const approved = new Date('2022-03-07T02:00:00.000Z');
    s.orgs.orgs.set(org, ProviderOrg.restore({ ...s.orgs.orgs.get(org)!.snapshot(), approvedAt: approved }));
    const member = (n: number, role: 'owner' | 'admin' | 'operator', takesJobs: boolean, removedAt: Date | null = null) =>
      s.orgs.members.push({ id: id(1500 + n), orgId: org, userId: id(1600 + n), role, joinedAt: T0, removedAt, takesJobs });
    member(1, 'owner', true);
    member(2, 'admin', false);
    member(3, 'admin', true);
    member(4, 'operator', false);
    member(5, 'operator', false, T0);
    s.orgs.members.push({ id: id(1599), orgId: id(999), userId: id(1699), role: 'operator', joinedAt: T0, removedAt: null, takesJobs: false });
    expect(await s.profile.execute(null, org, {})).toMatchObject({ teamSize: 3, memberSince: approved.toISOString() });
  });

  it('from an address outside its cities: out of area (Book now blocked, Ask a question stays)', async () => {
    const s = setup();
    const org = s.business('Jakarta AC', { areas: [JAKARTA] });
    expect(await s.profile.execute(ana, org, { addressId: HOME })).toMatchObject({ servesAddress: false });
    s.customers.addresses.set(`${ana.userId}:${HOME}`, { label: 'Home', lat: -5.0, lng: 106.9 });
    expect(await s.profile.execute(ana, s.business('Bekasi AC'), { addressId: HOME })).toMatchObject({ servesAddress: false });
  });
});

describe('Search suggestions', () => {
  it('suggests categories, service titles of live providers and live provider names, 5 of each at most', async () => {
    const s = setup();
    const live = s.business('Clean Pro');
    s.catalog.publicListings.set(live, [ac('Deep cleaning'), ac('deep CLEANING'), ac('Cleaning plus')]);
    const draft = s.business('Clean Draft', { status: 'draft' });
    s.catalog.publicListings.set(draft, [ac('Secret cleaning')]);
    for (let i = 0; i < 6; i += 1) s.business(`Cleaner ${i}`);

    const result = await s.suggest.execute({ q: 'clean' });
    expect(result.categoryIds).toEqual([]);
    expect(result.services).toEqual(['Deep cleaning', 'Cleaning plus']);
    expect(result.providers.map((p) => p.name)).toEqual(['Clean Pro', 'Cleaner 0', 'Cleaner 1', 'Cleaner 2', 'Cleaner 3']);
    expect((await s.suggest.execute({ q: 'mass' })).categoryIds).toEqual([MASSAGE]);
  });
});

describe('Saved providers (the heart)', () => {
  it('a customer saves a live provider, sees it under Saved providers, and unsaves it', async () => {
    const s = setup();
    const a = s.business('Alpha AC');
    const b = s.business('Beta AC');
    await s.save.save(ana, a);
    s.clock.advanceMinutes(1);
    await s.save.save(ana, b);
    expect((await s.saved.execute(ana, {})).map((c) => [c.name, c.saved])).toEqual([
      ['Beta AC', true],
      ['Alpha AC', true],
    ]);
    await s.save.unsave(ana, a);
    expect((await s.saved.execute(ana, {})).map((c) => c.name)).toEqual(['Beta AC']);
  });

  it("can't save a provider that isn't live", async () => {
    const s = setup();
    await expect(s.save.save(ana, s.business('Draft AC', { status: 'draft' }))).rejects.toBeInstanceOf(NotFoundError);
  });

  it('leaves out a saved provider that stopped being live, and keeps it for when it is back', async () => {
    const s = setup();
    const org = s.business('Cool AC');
    await s.save.save(ana, org);
    s.orgs.orgs.set(org, ProviderOrg.restore({ ...s.orgs.orgs.get(org)!.snapshot(), status: 'suspended' }));
    expect(await s.saved.execute(ana, {})).toEqual([]);
    expect(await s.customers.savedProviders(ana.userId)).toEqual([org]);
  });
});
