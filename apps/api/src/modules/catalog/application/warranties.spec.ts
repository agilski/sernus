import type { ListingRequest, ProviderMemberRole, WarrantyRequest } from '@sernus/contracts';
import { policyFor } from '../../../shared/application/access/provider-policy.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../../shared/domain/errors.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { InMemoryListings, InMemoryWarranties } from '../../../../test/fakes/catalog.fakes.js';
import { Listing } from '../domain/listing.js';
import { ListingOwners, type ListingOwner } from './ports/listing-owners.js';
import { WarrantiesUseCase } from './warranties.js';

const T0 = new Date('2026-12-28T03:00:00.000Z');
const T1 = new Date('2026-12-28T04:00:00.000Z');
const ORG = '0193a1b2-0000-7000-8000-0000000000a1';
const OTHER_ORG = '0193a1b2-0000-7000-8000-0000000000a2';
const CLEANING = '0193a1b2-0000-7000-8000-0000000000c1';
const INSTALL = '0193a1b2-0000-7000-8000-0000000000c2';
const PAUSED = '0193a1b2-0000-7000-8000-0000000000c3';
const GONE = '0193a1b2-0000-7000-8000-0000000000c4';
const THEIRS = '0193a1b2-0000-7000-8000-0000000000c9';
const service = (title: string): ListingRequest => ({ serviceType: 'standard', title, description: null, price: 150000, duration: { kind: 'hours', hours: 2 }, maxQuantity: 1 });
const freon: WarrantyRequest = { title: '1-year freon warranty', covered: 'Freon leaks after a refill', length: { value: 1, unit: 'years' }, serviceIds: [CLEANING] };

const restore = (l: { id: string; orgId: string; title: string; status: 'active' | 'paused'; deletedAt: Date | null }) =>
  Listing.restore({ id: l.id, orgId: l.orgId, details: service(l.title), status: l.status, createdAt: T0, updatedAt: T0, deletedAt: l.deletedAt, version: 1 });

const setup = (owner: ListingOwner = { categoryId: null, editable: true }) => {
  const listings = new InMemoryListings();
  const add = (id: string, orgId: string, title: string, extra: { status?: 'paused'; deletedAt?: Date } = {}) => {
    listings.rows.set(id, restore({ id, orgId, title, status: extra.status ?? 'active', deletedAt: extra.deletedAt ?? null }));
  };
  add(CLEANING, ORG, 'AC cleaning');
  add(INSTALL, ORG, 'AC installation');
  add(PAUSED, ORG, 'AC repair', { status: 'paused' });
  add(GONE, ORG, 'Old service', { deletedAt: T0 });
  add(THEIRS, OTHER_ORG, 'Their cleaning');
  const owners = new ListingOwners();
  owners.use({ businessOf: async (orgId) => (orgId === ORG ? owner : { categoryId: null, editable: true }) });
  const warranties = new InMemoryWarranties();
  const clock = new FakeClock(T0);
  const as = (role: ProviderMemberRole, orgId = ORG) => {
    const context = { userId: `0193a1b2-0000-7000-8000-00000000090${role.length}`, orgId, role };
    return { ...context, policy: policyFor(context) };
  };
  return { warranties, listings, clock, as, uc: new WarrantiesUseCase(warranties, listings, owners, clock) };
};

describe('Warranties (roadmap 11.2)', () => {
  it('the Owner and Admins add them; every member sees them with the services they cover', async () => {
    const s = setup();
    const added = await s.uc.create(s.as('admin'), { ...freon, serviceIds: [CLEANING, PAUSED] });
    expect(added).toEqual({
      id: expect.any(String),
      ...freon,
      serviceIds: undefined,
      services: [
        { id: CLEANING, title: 'AC cleaning' },
        { id: PAUSED, title: 'AC repair' },
      ],
      version: 1,
      updatedAt: T0.toISOString(),
    });
    await expect(s.uc.create(s.as('operator'), freon)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await s.uc.list(s.as('operator'))).toEqual([added]);
    expect(await s.uc.list(s.as('owner', OTHER_ORG))).toEqual([]);
  });

  it('covers only the business’s own services that still exist', async () => {
    const s = setup();
    await expect(s.uc.create(s.as('owner'), { ...freon, serviceIds: [THEIRS] })).rejects.toMatchObject({ code: 'WARRANTY_SERVICE_UNKNOWN' });
    await expect(s.uc.create(s.as('owner'), { ...freon, serviceIds: [GONE] })).rejects.toMatchObject({ code: 'WARRANTY_SERVICE_UNKNOWN' });
  });

  it('a service deleted later drops off the list (the warranty stays)', async () => {
    const s = setup();
    await s.uc.create(s.as('owner'), { ...freon, serviceIds: [CLEANING, INSTALL] });
    s.listings.rows.set(INSTALL, restore({ id: INSTALL, orgId: ORG, title: 'AC installation', status: 'active', deletedAt: T1 }));
    expect((await s.uc.list(s.as('owner')))[0]!.services).toEqual([{ id: CLEANING, title: 'AC cleaning' }]);
  });

  it('at most 20 per business', async () => {
    const s = setup();
    for (let i = 0; i < 20; i++) await s.uc.create(s.as('owner'), freon);
    await expect(s.uc.create(s.as('owner'), freon)).rejects.toMatchObject({ code: 'TOO_MANY_WARRANTIES' });
  });

  it('edits need the version the screen saw; the same details save nothing', async () => {
    const s = setup();
    const added = await s.uc.create(s.as('owner'), freon);
    s.clock.set(T1);
    const edited = await s.uc.edit(s.as('admin'), added.id, { ...freon, length: { value: 2, unit: 'years' }, version: 1 });
    expect(edited).toMatchObject({ length: { value: 2, unit: 'years' }, version: 2, updatedAt: T1.toISOString() });
    await expect(s.uc.edit(s.as('admin'), added.id, { ...freon, version: 1 })).rejects.toBeInstanceOf(ConflictError);
    expect(await s.uc.edit(s.as('admin'), added.id, { ...freon, length: { value: 2, unit: 'years' }, version: 2 })).toMatchObject({ version: 2 });
    await expect(s.uc.edit(s.as('operator'), added.id, { ...freon, version: 2 })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('an edit that loses the race is a conflict', async () => {
    const s = setup();
    const added = await s.uc.create(s.as('owner'), freon);
    s.warranties.staleNextSave = true;
    await expect(s.uc.edit(s.as('owner'), added.id, { ...freon, title: 'Freon warranty', version: 1 })).rejects.toBeInstanceOf(ConflictError);
  });

  it('deleting one: the Owner or an Admin, their own business only', async () => {
    const s = setup();
    const added = await s.uc.create(s.as('owner'), freon);
    await expect(s.uc.remove(s.as('operator'), added.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(s.uc.remove(s.as('owner', OTHER_ORG), added.id)).rejects.toBeInstanceOf(NotFoundError);
    await s.uc.remove(s.as('admin'), added.id);
    expect(await s.uc.list(s.as('owner'))).toEqual([]);
    await expect(s.uc.edit(s.as('owner'), added.id, { ...freon, version: 1 })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('nothing changes while Sernus reviews the business', async () => {
    const s = setup({ categoryId: null, editable: false });
    await expect(s.uc.create(s.as('owner'), freon)).rejects.toMatchObject({ code: 'BUSINESS_LOCKED' });
  });

  it('customers see each warranty with its active services; one covering none is left out', async () => {
    const s = setup();
    const both = await s.uc.create(s.as('owner'), { ...freon, serviceIds: [CLEANING, PAUSED] });
    await s.uc.create(s.as('owner'), { ...freon, title: 'Repair warranty', serviceIds: [PAUSED] });
    expect(await s.uc.publicOf(ORG)).toEqual([{ id: both.id, title: freon.title, covered: freon.covered, length: freon.length, services: [{ id: CLEANING, title: 'AC cleaning' }] }]);
  });

  it('an invoice gets the warranties covering its service, oldest first', async () => {
    const s = setup();
    await s.uc.create(s.as('owner'), freon);
    await s.uc.create(s.as('owner'), { ...freon, title: 'Install warranty', serviceIds: [INSTALL] });
    await s.uc.create(s.as('owner'), { ...freon, title: '30-day service guarantee', length: { value: 30, unit: 'days' }, serviceIds: [INSTALL, CLEANING] });
    expect(await s.uc.forService(ORG, CLEANING)).toEqual([
      { title: freon.title, covered: freon.covered, length: freon.length },
      { title: '30-day service guarantee', covered: freon.covered, length: { value: 30, unit: 'days' } },
    ]);
    expect(await s.uc.forService(OTHER_ORG, CLEANING)).toEqual([]);
  });
});
