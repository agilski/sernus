import type { ProviderMemberRole } from '@sernus/contracts';
import { policyFor } from '../../../shared/application/access/provider-policy.js';
import { ConflictError, ForbiddenError } from '../../../shared/domain/errors.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { FakeCatalog, FakeProviderMedia, InMemoryClosedDates, InMemoryProviderOrgs } from '../../../../test/fakes/providers.fakes.js';
import { ProviderOrg } from '../domain/provider-org.js';
import { OrgSetupFacts } from './org-setup-facts.js';
import { GetOwnerIdUseCase, SetOwnerIdUseCase } from './owner-id.use-case.js';
import {
  AddBankAccountUseCase,
  ListPaymentMethodsUseCase,
  MakeMainAccountUseCase,
  RemovePaymentMethodUseCase,
  SetQrisUseCase,
} from './payment-methods.use-case.js';
import {
  AddClosedDateUseCase,
  GetProfileUseCase,
  RemoveClosedDateUseCase,
  SetLinksUseCase,
  SetLocationUseCase,
  SetPhotosUseCase,
  SetWorkingHoursUseCase,
  UpdateBasicsUseCase,
} from './setup.use-case.js';

// 2026-12-11 22:00 in Jakarta (UTC+7) is still 15:00 UTC: "today" is the 11th there.
const T0 = new Date('2026-12-11T15:00:00.000Z');
const ORG = '0193a1b2-0000-7000-8000-0000000000a1';
const AC = '0193a1b2-0000-7000-8000-0000000000d1';
const OTHER = '0193a1b2-0000-7000-8000-0000000000d2';
const BEKASI = '0193a1b2-0000-7000-8000-0000000000e1';
const JAKARTA = '0193a1b2-0000-7000-8000-0000000000e2';
const id = (n: number) => `0193a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const users: Record<ProviderMemberRole, string> = { owner: id(901), admin: id(902), operator: id(903) };

const setup = () => {
  const orgs = new InMemoryProviderOrgs();
  const { org, owner } = ProviderOrg.start({ orgId: ORG, memberId: id(800), userId: users.owner, now: T0 });
  orgs.orgs.set(org.id, org);
  orgs.members.push(owner);
  const catalog = new FakeCatalog();
  catalog.categories.set(AC, 'ac').set(OTHER, 'other');
  catalog.liveAreas.add(BEKASI);
  const media = new FakeProviderMedia();
  const closedDates = new InMemoryClosedDates();
  const clock = new FakeClock(T0);
  const as = (role: ProviderMemberRole) => {
    const context = { userId: users[role], orgId: ORG, role };
    return { ...context, policy: policyFor(context) };
  };
  const profile = new GetProfileUseCase(orgs, closedDates, clock);
  return {
    orgs,
    media,
    closedDates,
    as,
    profile,
    basics: new UpdateBasicsUseCase(orgs, profile, catalog),
    location: new SetLocationUseCase(orgs, profile, catalog),
    photos: new SetPhotosUseCase(orgs, profile, media),
    hours: new SetWorkingHoursUseCase(orgs, profile, clock),
    links: new SetLinksUseCase(orgs, profile),
    addClosed: new AddClosedDateUseCase(orgs, closedDates, clock),
    removeClosed: new RemoveClosedDateUseCase(orgs, closedDates),
    listPayment: new ListPaymentMethodsUseCase(orgs),
    addBank: new AddBankAccountUseCase(orgs),
    setQris: new SetQrisUseCase(orgs, media),
    makeMain: new MakeMainAccountUseCase(orgs),
    removePayment: new RemovePaymentMethodUseCase(orgs, media),
    getOwnerId: new GetOwnerIdUseCase(orgs),
    setOwnerId: new SetOwnerIdUseCase(orgs, media, clock),
    catalog,
    facts: new OrgSetupFacts(orgs, catalog),
  };
};

const basicsBody = { name: 'AC Teknik Jaya', details: null, yearsExperience: 8, categoryId: AC, suggestedCategory: null, specialties: ['AC servicing'] };
const bankBody = { bank: 'bca' as const, accountNumber: '1234567890', accountHolder: 'Budi' };

describe('Profile', () => {
  it('every member sees the setup data, with the pre-set hours', async () => {
    const s = setup();
    const profile = await s.profile.execute(s.as('operator'));
    expect(profile).toMatchObject({ id: ORG, status: 'draft', name: null, categoryLocked: false, workingHoursSaved: false, timeZone: 'Asia/Jakarta' });
    expect(profile.workingHours).toHaveLength(6);
  });
});

describe('Step 1: business basics', () => {
  it('admins and the Owner save them; operators can’t', async () => {
    const s = setup();
    expect(await s.basics.execute(s.as('admin'), basicsBody)).toMatchObject({ name: 'AC Teknik Jaya', categoryId: AC, specialties: ['AC servicing'] });
    await expect(s.basics.execute(s.as('operator'), basicsBody)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('an unknown category is refused', async () => {
    const s = setup();
    await expect(s.basics.execute(s.as('owner'), { ...basicsBody, categoryId: id(5) })).rejects.toMatchObject({ code: 'CATEGORY_UNKNOWN' });
  });

  it('Other keeps the suggestion for Sernus (OB-05)', async () => {
    const s = setup();
    const profile = await s.basics.execute(s.as('owner'), { ...basicsBody, categoryId: OTHER, suggestedCategory: 'Pool cleaning' });
    expect(profile).toMatchObject({ categoryId: OTHER, suggestedCategory: 'Pool cleaning' });
  });

  it('a save based on an older copy loses (409)', async () => {
    const s = setup();
    const stale = await s.orgs.get(ORG);
    await s.basics.execute(s.as('owner'), basicsBody);
    s.orgs.get = async () => stale;
    await expect(s.basics.execute(s.as('admin'), { ...basicsBody, name: 'Other name' })).rejects.toBeInstanceOf(ConflictError);
  });

  it('nothing changes while Sernus reviews it', async () => {
    const s = setup();
    s.orgs.update(ORG, { status: 'in_review' });
    await expect(s.basics.execute(s.as('owner'), basicsBody)).rejects.toMatchObject({ code: 'BUSINESS_LOCKED' });
  });
});

describe('Step 2: location and areas', () => {
  const body = { address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.98, areaIds: [BEKASI] };

  it('saves a live area', async () => {
    const s = setup();
    expect(await s.location.execute(s.as('owner'), body)).toMatchObject({ areaIds: [BEKASI], location: { lat: -6.24 } });
  });

  it('refuses areas that aren’t live, naming them', async () => {
    const s = setup();
    await expect(s.location.execute(s.as('owner'), { ...body, areaIds: [BEKASI, JAKARTA] })).rejects.toMatchObject({
      code: 'AREA_NOT_AVAILABLE',
      details: { areaIds: [JAKARTA] },
    });
  });

  it('keeps an area Sernus hid that the business already serves, but it can’t be picked again once dropped (13.3)', async () => {
    const s = setup();
    s.catalog.liveAreas.add(JAKARTA);
    await s.location.execute(s.as('owner'), { ...body, areaIds: [BEKASI, JAKARTA] });
    s.catalog.liveAreas.delete(JAKARTA);
    expect(await s.location.execute(s.as('owner'), { ...body, address: 'Jl. Ahmad Yani 2, Bekasi', areaIds: [BEKASI, JAKARTA] })).toMatchObject({ areaIds: [BEKASI, JAKARTA] });
    await s.location.execute(s.as('owner'), { ...body, areaIds: [BEKASI] });
    await expect(s.location.execute(s.as('owner'), { ...body, areaIds: [BEKASI, JAKARTA] })).rejects.toMatchObject({ code: 'AREA_NOT_AVAILABLE', details: { areaIds: [JAKARTA] } });
  });
});

describe('Step 6: photos', () => {
  it('attaches new photos for the uploader and deletes the ones left out after saving', async () => {
    const s = setup();
    await s.photos.execute(s.as('admin'), { profileMediaId: id(2), galleryMediaIds: [id(1), id(3)] });
    expect(s.media.attached.map((a) => [a.mediaId, a.by, a.orgId, a.purposes.join()])).toEqual([
      [id(2), users.admin, ORG, 'provider_photo'],
      [id(1), users.admin, ORG, 'provider_photo'],
      [id(3), users.admin, ORG, 'provider_photo'],
    ]);
    // The Owner keeps the admin's first gallery photo (not attached again) and drops the rest.
    await s.photos.execute(s.as('owner'), { profileMediaId: id(4), galleryMediaIds: [id(1)] });
    expect(s.media.attached.slice(3).map((a) => a.mediaId)).toEqual([id(4)]);
    expect(s.media.removed).toEqual([id(2), id(3)]);
  });

  it('saves nothing when a new file can’t be attached', async () => {
    const s = setup();
    s.media.notMine.add(id(2));
    await expect(s.photos.execute(s.as('owner'), { profileMediaId: id(2), galleryMediaIds: [id(1)] })).rejects.toThrow();
    expect((await s.profile.execute(s.as('owner'))).photos).toEqual({ profileMediaId: null, galleryMediaIds: [] });
  });
});

describe('Step 7: working hours and closed dates', () => {
  it('saving the hours marks the step done', async () => {
    const s = setup();
    const profile = await s.hours.execute(s.as('admin'), { days: [{ weekday: 1, opens: '09:00', closes: '18:00' }] });
    expect(profile).toMatchObject({ workingHours: [{ weekday: 1, opens: '09:00', closes: '18:00' }], workingHoursSaved: true });
  });

  it('closed dates from today (provider time) up to a year ahead', async () => {
    const s = setup();
    await s.addClosed.execute(s.as('admin'), { date: '2026-12-11', reason: null });
    await s.addClosed.execute(s.as('admin'), { date: '2026-12-25', reason: 'Christmas' });
    await expect(s.addClosed.execute(s.as('admin'), { date: '2026-12-10', reason: null })).rejects.toMatchObject({ code: 'CLOSED_DATE_IN_PAST' });
    await expect(s.addClosed.execute(s.as('admin'), { date: '2027-12-12', reason: null })).rejects.toMatchObject({ code: 'CLOSED_DATE_TOO_FAR' });
    expect((await s.profile.execute(s.as('operator'))).closedDates).toEqual([
      { date: '2026-12-11', reason: null },
      { date: '2026-12-25', reason: 'Christmas' },
    ]);
    await s.removeClosed.execute(s.as('owner'), '2026-12-25');
    expect((await s.profile.execute(s.as('operator'))).closedDates).toHaveLength(1);
  });

  it('operators can’t change hours or closed dates', async () => {
    const s = setup();
    await expect(s.hours.execute(s.as('operator'), { days: [{ weekday: 1, opens: '09:00', closes: '18:00' }] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(s.addClosed.execute(s.as('operator'), { date: '2026-12-25', reason: null })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('Step 8: online links', () => {
  it('saves the links', async () => {
    const s = setup();
    const links = { website: { value: 'https://a.id', on: true }, instagram: null, facebook: null, googleMaps: null };
    expect((await s.links.execute(s.as('admin'), links)).links).toEqual(links);
  });
});

describe('Step 4: payment methods', () => {
  it('only the Owner adds, makes main and removes; everyone sees them', async () => {
    const s = setup();
    const [first] = await s.addBank.execute(s.as('owner'), bankBody);
    await expect(s.addBank.execute(s.as('admin'), { ...bankBody, accountNumber: '9876543210' })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await s.listPayment.execute(s.as('operator'))).toEqual([expect.objectContaining({ id: first!.id, kind: 'bank', isMain: true })]);
  });

  it('QRIS: attaches the image, and a replaced or removed one is deleted', async () => {
    const s = setup();
    await s.setQris.execute(s.as('owner'), { mediaId: id(50) });
    expect(s.media.attached).toEqual([{ mediaId: id(50), by: users.owner, orgId: ORG, purposes: ['qris_code'] }]);
    const methods = await s.setQris.execute(s.as('owner'), { mediaId: id(51) });
    expect(s.media.removed).toEqual([id(50)]);
    await s.removePayment.execute(s.as('owner'), methods[0]!.id);
    expect(s.media.removed).toEqual([id(50), id(51)]);
  });

  it('switches the main account', async () => {
    const s = setup();
    await s.addBank.execute(s.as('owner'), bankBody);
    const methods = await s.addBank.execute(s.as('owner'), { ...bankBody, accountNumber: '9876543210' });
    const after = await s.makeMain.execute(s.as('owner'), methods[1]!.id);
    expect(after.map((m) => m.kind === 'bank' && m.isMain)).toEqual([false, true]);
  });
});

describe('Step 5: Owner ID', () => {
  it('only the Owner uploads it; a replaced KTP is deleted', async () => {
    const s = setup();
    await expect(s.setOwnerId.execute(s.as('admin'), { mediaId: id(60) })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await s.setOwnerId.execute(s.as('owner'), { mediaId: id(60) })).toEqual({ uploaded: true, uploadedAt: T0.toISOString() });
    expect(s.media.attached).toEqual([{ mediaId: id(60), by: users.owner, orgId: ORG, purposes: ['ktp'] }]);
    await s.setOwnerId.execute(s.as('owner'), { mediaId: id(61) });
    expect(s.media.removed).toEqual([id(60)]);
    expect(await s.getOwnerId.execute(s.as('owner'))).toEqual({ uploaded: true, uploadedAt: T0.toISOString() });
    await expect(s.getOwnerId.execute(s.as('admin'))).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('Setup facts', () => {
  it('come from the business’s data and the catalog’s services; team counts once someone joins', async () => {
    const s = setup();
    await s.basics.execute(s.as('owner'), basicsBody);
    await s.addBank.execute(s.as('owner'), bankBody);
    expect(await s.facts.of(ORG)).toMatchObject({ business_basics: true, payment: true, location: false, services: false, team: false });
    s.orgs.members.push({ id: id(801), orgId: ORG, userId: users.operator, role: 'operator', joinedAt: T0, removedAt: null, takesJobs: false });
    expect((await s.facts.of(ORG)).team).toBe(true);
    s.catalog.withListings.add(ORG);
    expect((await s.facts.of(ORG)).services).toBe(true);
  });
});
