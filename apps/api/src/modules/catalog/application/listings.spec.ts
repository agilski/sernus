import type { ListingRequest, ProviderMemberRole } from '@sernus/contracts';
import { policyFor } from '../../../shared/application/access/provider-policy.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../../shared/domain/errors.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { InMemoryListings } from '../../../../test/fakes/catalog.fakes.js';
import { Category, LAUNCH_CATEGORY_RULES } from '../domain/category.js';
import { CatalogLookup } from './catalog-lookup.js';
import {
  CreateListingUseCase,
  DeleteListingUseCase,
  ListListingsUseCase,
  PauseListingUseCase,
  ResumeListingUseCase,
  UpdateListingUseCase,
} from './listings.use-case.js';
import { ListingOwners, type ListingOwner } from './ports/listing-owners.js';

const T0 = new Date('2026-12-11T03:00:00.000Z');
const ORG = '0193a1b2-0000-7000-8000-0000000000a1';
const OTHER_ORG = '0193a1b2-0000-7000-8000-0000000000a2';
const AC = '0193a1b2-0000-7000-8000-0000000000d1';
const MASSAGE = '0193a1b2-0000-7000-8000-0000000000d3';
const standard: ListingRequest = { serviceType: 'standard', title: 'AC cleaning', description: null, price: 150000, duration: { kind: 'hours', hours: 2 }, maxQuantity: 10 };
const quote: ListingRequest = { serviceType: 'quote', title: 'AC setup', description: null, priceFrom: null, minimumNoticeDays: 7, duration: { kind: 'full_day' }, deposit: null };

const setup = (owner: ListingOwner = { categoryId: AC, editable: true }) => {
  const listings = new InMemoryListings();
  const businesses = new Map<string, ListingOwner>([[ORG, owner], [OTHER_ORG, { categoryId: AC, editable: true }]]);
  const owners = new ListingOwners();
  owners.use({ businessOf: async (orgId) => businesses.get(orgId) ?? null });
  const categories = {
    list: async () => [
      Category.restore({ id: AC, slug: 'ac', name: { en: 'AC' }, sortOrder: 1, rules: LAUNCH_CATEGORY_RULES.ac }),
      Category.restore({ id: MASSAGE, slug: 'massage', name: { en: 'Massage' }, sortOrder: 3, rules: { ...LAUNCH_CATEGORY_RULES.massage, serviceTypes: ['standard'] } }),
    ],
  };
  const clock = new FakeClock(T0);
  const inUse = new Set<string>();
  const pending = new Map<string, string[]>();
  const facts = {
    ongoingWith: async () => null,
    hasOngoing: async () => false,
    serviceInUse: async (id: string) => inUse.has(id),
    awaitingAnswer: async (id: string) => pending.get(id) ?? [],
    completedCount: async () => 0,
  };
  const as = (role: ProviderMemberRole, orgId = ORG) => {
    const context = { userId: `0193a1b2-0000-7000-8000-00000000090${role.length}`, orgId, role };
    return { ...context, policy: policyFor(context) };
  };
  return {
    listings,
    businesses,
    inUse,
    pending,
    as,
    list: new ListListingsUseCase(listings),
    create: new CreateListingUseCase(listings, owners, categories, clock),
    update: new UpdateListingUseCase(listings, owners, categories, clock),
    pause: new PauseListingUseCase(listings, owners, facts, clock),
    resume: new ResumeListingUseCase(listings, owners, clock),
    remove: new DeleteListingUseCase(listings, owners, facts, clock),
    lookup: new CatalogLookup(categories, { list: async () => [], areaAt: async () => null }, listings),
  };
};

describe('Services (roadmap 3.4)', () => {
  it('admins and the Owner add services; every member sees them', async () => {
    const s = setup();
    const created = await s.create.execute(s.as('admin'), standard);
    expect(created).toMatchObject({ status: 'active', serviceType: 'standard', price: 150000, updatedAt: T0.toISOString() });
    await expect(s.create.execute(s.as('operator'), standard)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await s.list.execute(s.as('operator'))).toEqual([created]);
  });

  it('needs the category first, and only its service types', async () => {
    await expect(setup({ categoryId: null, editable: true }).create.execute(setup().as('owner'), standard)).rejects.toMatchObject({ code: 'LISTING_NEEDS_CATEGORY' });
    const massage = setup({ categoryId: MASSAGE, editable: true });
    await expect(massage.create.execute(massage.as('owner'), quote)).rejects.toMatchObject({ code: 'SERVICE_TYPE_NOT_ALLOWED' });
  });

  it('nothing changes while Sernus reviews the business', async () => {
    const s = setup();
    const { id } = await s.create.execute(s.as('owner'), standard);
    s.businesses.set(ORG, { categoryId: AC, editable: false });
    await expect(s.create.execute(s.as('owner'), standard)).rejects.toMatchObject({ code: 'BUSINESS_LOCKED' });
    await expect(s.update.execute(s.as('owner'), id, standard)).rejects.toMatchObject({ code: 'BUSINESS_LOCKED' });
    await expect(s.pause.execute(s.as('owner'), id)).rejects.toMatchObject({ code: 'BUSINESS_LOCKED' });
  });

  it('refuses a service past the limit', async () => {
    const s = setup();
    s.listings.max = 1;
    await s.create.execute(s.as('owner'), standard);
    await expect(s.create.execute(s.as('owner'), standard)).rejects.toMatchObject({ code: 'TOO_MANY_LISTINGS' });
  });

  it('edits, pauses and resumes; another business’s service is not found', async () => {
    const s = setup();
    const { id } = await s.create.execute(s.as('owner'), standard);
    expect(await s.update.execute(s.as('admin'), id, { ...standard, price: 175000 })).toMatchObject({ price: 175000 });
    expect(await s.pause.execute(s.as('admin'), id)).toMatchObject({ status: 'paused' });
    expect(await s.resume.execute(s.as('admin'), id)).toMatchObject({ status: 'active' });
    await expect(s.update.execute(s.as('owner', OTHER_ORG), id, standard)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('an edit from an older copy loses (409)', async () => {
    const s = setup();
    const { id } = await s.create.execute(s.as('owner'), standard);
    s.listings.staleNextGet = true;
    await expect(s.update.execute(s.as('admin'), id, { ...standard, title: 'Second' })).rejects.toBeInstanceOf(ConflictError);
  });

  it('OB-04: the last service can’t be deleted, during setup or after', async () => {
    const s = setup();
    const first = await s.create.execute(s.as('owner'), standard);
    await expect(s.remove.execute(s.as('owner'), first.id)).rejects.toMatchObject({ code: 'LAST_LISTING' });
    const second = await s.create.execute(s.as('owner'), quote);
    await s.remove.execute(s.as('owner'), first.id);
    expect((await s.list.execute(s.as('owner'))).map((l) => l.id)).toEqual([second.id]);
    await expect(s.update.execute(s.as('owner'), first.id, standard)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('a service can’t be paused while bookings for it wait for an answer; it pauses once they are answered', async () => {
    const s = setup();
    const first = await s.create.execute(s.as('owner'), standard);
    const B = '0193a1b2-0000-7000-8000-0000000000b1';
    s.pending.set(first.id, [B]);
    await expect(s.pause.execute(s.as('admin'), first.id)).rejects.toMatchObject({ code: 'SERVICE_HAS_PENDING', details: { bookingIds: [B] } });
    expect((await s.list.execute(s.as('owner'))).find((l) => l.id === first.id)?.status).toBe('active');
    s.pending.delete(first.id);
    expect(await s.pause.execute(s.as('admin'), first.id)).toMatchObject({ status: 'paused' });
  });

  it('a service with bookings not finished can’t be deleted (the app offers pause)', async () => {
    const s = setup();
    const first = await s.create.execute(s.as('owner'), standard);
    await s.create.execute(s.as('owner'), quote);
    s.inUse.add(first.id);
    await expect(s.remove.execute(s.as('owner'), first.id)).rejects.toMatchObject({ code: 'SERVICE_IN_USE' });
    s.inUse.delete(first.id);
    await s.remove.execute(s.as('owner'), first.id);
  });

  it('every change goes out as ListingChanged', async () => {
    const s = setup();
    const { id } = await s.create.execute(s.as('owner'), standard);
    await s.pause.execute(s.as('owner'), id);
    expect(s.listings.events.map((e) => e.payload)).toEqual([
      { listingId: id, orgId: ORG, change: 'created' },
      { listingId: id, orgId: ORG, change: 'paused' },
    ]);
  });

  it('setup step 3 counts services, paused ones too', async () => {
    const s = setup();
    expect(await s.lookup.hasListings(ORG)).toBe(false);
    const { id } = await s.create.execute(s.as('owner'), standard);
    await s.pause.execute(s.as('owner'), id);
    expect(await s.lookup.hasListings(ORG)).toBe(true);
  });
});

describe('What customers see of services (roadmap 4.1)', () => {
  it('lists only active services per business, without team fields', async () => {
    const s = setup();
    const shown = await s.create.execute(s.as('owner'), standard);
    const paused = await s.create.execute(s.as('owner'), { ...standard, title: 'AC repair' });
    await s.pause.execute(s.as('owner'), paused.id);
    const other = await s.create.execute(s.as('owner', OTHER_ORG), quote);

    const byOrg = await s.lookup.publicListingsOf([ORG, OTHER_ORG, MASSAGE]);
    expect(byOrg.get(ORG)).toEqual([{ ...standard, id: shown.id }]);
    expect(byOrg.get(OTHER_ORG)?.map((l) => l.id)).toEqual([other.id]);
    expect(byOrg.get(MASSAGE)).toEqual([]);
  });

  it('finds active services whose title contains the text, any case', async () => {
    const s = setup();
    await s.create.execute(s.as('owner'), standard);
    const paused = await s.create.execute(s.as('owner', OTHER_ORG), { ...standard, title: 'Split AC cleaning' });
    await s.pause.execute(s.as('owner', OTHER_ORG), paused.id);
    await s.create.execute(s.as('owner', OTHER_ORG), quote);

    expect(await s.lookup.servicesMatching('CLEAN', 10)).toEqual([{ orgId: ORG, title: 'AC cleaning' }]);
    expect((await s.lookup.servicesMatching('ac', 10)).map((m) => m.title).sort()).toEqual(['AC cleaning', 'AC setup']);
    expect(await s.lookup.servicesMatching('ac', 1)).toHaveLength(1);
  });

  it('finds categories by name in any language, any case', async () => {
    const s = setup();
    expect(await s.lookup.categoriesMatching('mass')).toEqual([MASSAGE]);
    expect(await s.lookup.categoriesMatching('zzz')).toEqual([]);
  });
});
