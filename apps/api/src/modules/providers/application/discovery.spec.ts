import type { ProviderOrgStatus, PublicListing } from '@sernus/contracts';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { NotFoundError } from '../../../shared/domain/errors.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { FakeCatalog, FakeCustomers, FakeProviderMedia, InMemoryProviderOrgs, InMemoryProviderSearch } from '../../../../test/fakes/providers.fakes.js';
import { ProviderOrg } from '../domain/provider-org.js';
import {
  GetPublicProfileUseCase,
  ListSavedProvidersUseCase,
  SaveProviderUseCase,
  SearchProvidersUseCase,
  SuggestProvidersUseCase,
} from './discovery.use-case.js';

const T0 = new Date('2026-12-11T03:00:00.000Z');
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

  let n = 0;
  /** A business with this name, category, base and served areas. */
  const business = (name: string, opts: { category?: string; lat?: number; lng?: number; areas?: string[]; status?: ProviderOrgStatus } = {}) => {
    n += 1;
    const { org } = ProviderOrg.start({ orgId: id(n), memberId: id(100 + n), userId: id(200 + n), now: T0 });
    orgs.orgs.set(
      org.id,
      ProviderOrg.restore({
        ...org.snapshot(),
        name,
        status: opts.status ?? 'live',
        categoryId: opts.category ?? AC,
        location: { address: `Jl. ${name}`, lat: opts.lat ?? -6.24, lng: opts.lng ?? 106.98 },
        areaIds: opts.areas ?? [BEKASI],
      }),
    );
    return org.id;
  };

  return {
    orgs,
    catalog,
    media,
    customers,
    business,
    search: new SearchProvidersUseCase(search, catalog, media, customers),
    profile: new GetPublicProfileUseCase(orgs, search, catalog, media, customers),
    suggest: new SuggestProvidersUseCase(search, catalog),
    save: new SaveProviderUseCase(orgs, customers),
    saved: new ListSavedProvidersUseCase(search, catalog, media, customers),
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

  it('cards carry the photos, the service types, a rating placeholder and the heart', async () => {
    const s = setup();
    const org = s.business('Cool AC');
    s.orgs.orgs.set(org, ProviderOrg.restore({ ...s.orgs.orgs.get(org)!.snapshot(), photos: { coverMediaId: id(801), profileMediaId: id(802), galleryMediaIds: [id(803)] } }));
    s.media.publicFiles.add(id(801));
    s.catalog.publicListings.set(org, [ac('AC cleaning'), { ...ac('AC install'), serviceType: 'quote', priceFrom: null, minimumNoticeDays: 1, deposit: null } as PublicListing]);
    await s.customers.saveProvider(ana.userId, org);

    const [card] = (await s.search.execute(ana, { areaIds: [], page: 1 })).items;
    expect(card).toEqual({
      id: org,
      name: 'Cool AC',
      categoryId: AC,
      areaIds: [BEKASI],
      coverPhoto: { id: id(801), url: `https://files.test/${id(801)}`, thumbnailUrl: `https://files.test/${id(801)}/thumb` },
      profilePhoto: null,
      photoUrlsExpireAt: '2026-12-11T04:00:00.000Z',
      serviceTypes: ['standard', 'quote'],
      distanceMeters: null,
      rating: { average: null, count: 0 },
      saved: true,
    });
    expect((await s.search.execute(budi, { areaIds: [], page: 1 })).items[0]?.saved).toBe(false);
    expect((await s.search.execute(null, { areaIds: [], page: 1 })).items[0]?.saved).toBe(false);
  });
});

describe('Public provider profile (DS-05, DS-06, DS-08, DS-09)', () => {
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
        photos: { coverMediaId: id(801), profileMediaId: null, galleryMediaIds: [id(803), id(804)] },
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
        cover: { id: id(801), url: `https://files.test/${id(801)}`, thumbnailUrl: `https://files.test/${id(801)}/thumb` },
        profile: null,
        gallery: [{ id: id(803), url: `https://files.test/${id(803)}`, thumbnailUrl: `https://files.test/${id(803)}/thumb` }],
      },
      photoUrlsExpireAt: '2026-12-11T04:00:00.000Z',
      links: { website: 'https://cool.id', instagram: null, facebook: null, googleMaps: null },
      services: [service],
      rating: { average: null, count: 0 },
      distanceMeters: null,
      servesAddress: null,
      saved: false,
      timeZone: 'Asia/Jakarta',
    });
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
