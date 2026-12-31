import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, Area, Category, ProviderCard, ProviderSearchResult, ProviderSuggestions, PublicProviderProfile, SavedAddress, type ProviderOrgStatus } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { newId } from '../src/shared/domain/id.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated, with the Kota Bekasi boundary), Redis and the MinIO from `pnpm infra:up`.

const errorCode = (body: unknown) => ApiError.parse(body).error.code;
/** Alun-alun Bekasi, inside Kota Bekasi. */
const HOME = { label: 'Home', address: 'Jl. Melati 5, Bekasi', lat: -6.2349, lng: 106.9925 };

describe('Provider search and profile (e2e, roadmap 4.1)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let categories: Category[];
  let areas: Area[];
  const http = () => request(app.getHttpServer());
  const category = (slug: string) => categories.find((c) => c.slug === slug)!.id;
  const area = (slug: string) => areas.find((a) => a.slug === slug)!.id;
  /** In every name made here, so searches see only this run's providers. */
  const tag = `zq${Math.random().toString(36).slice(2, 8)}`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    categories = z.array(Category).parse((await http().get('/categories').expect(200)).body);
    areas = z.array(Area).parse((await http().get('/areas').expect(200)).body);
  });

  afterAll(async () => {
    await app.close();
  });

  const account = async (kind: 'customer' | 'staff') => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62815${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  const customerWithHome = async (home = HOME) => {
    const c = await account('customer');
    const address = SavedAddress.parse((await http().post('/user/addresses').set('authorization', c.auth).send(home).expect(201)).body);
    return { ...c, addressId: address.id };
  };

  /** A business straight in the database (setup and review have their own e2e specs). */
  const business = async (name: string, opts: { categorySlug?: string; lat?: number; lng?: number; areaSlugs?: string[]; status?: ProviderOrgStatus } = {}) => {
    const id = newId();
    const status = opts.status ?? 'live';
    const now = new Date();
    await prisma.providerOrg.create({
      data: {
        id,
        name: `${tag} ${name}`,
        status,
        submittedAt: status === 'draft' ? null : now,
        approvedAt: ['live', 'suspended'].includes(status) ? now : null,
        ...(status === 'suspended' ? { suspendedReason: 'Test suspension', suspendedAt: now } : {}),
        categoryId: category(opts.categorySlug ?? 'ac'),
        address: 'Jl. Ahmad Yani 1, Bekasi',
        lat: opts.lat ?? -6.24,
        lng: opts.lng ?? 106.99,
        createdAt: now,
        areas: { create: (opts.areaSlugs ?? ['bekasi']).map((slug) => ({ areaId: area(slug) })) },
      },
    });
    return id;
  };

  const service = (orgId: string, title: string, status: 'active' | 'paused' = 'active') =>
    prisma.serviceListing.create({
      data: { id: newId(), orgId, serviceType: 'standard', title, price: 150_000, durationKind: 'hours', durationHours: 1, maxQuantity: 1, status, createdAt: new Date(), updatedAt: new Date() },
    });

  const search = async (query: Record<string, string>, auth?: string) => {
    const req = http().get('/providers').query({ q: tag, ...query });
    const res = await (auth ? req.set('authorization', auth) : req).expect(200);
    return ProviderSearchResult.parse(res.body);
  };
  const names = (r: { items: { name: string }[] }) => r.items.map((c) => c.name.slice(tag.length + 1));

  it('DS-03, DS-08: lists live providers only, A–Z, to guests too', async () => {
    await business('Zeta AC');
    await business('Alpha AC');
    for (const status of ['draft', 'in_review', 'suspended'] as const) await business(`Hidden ${status}`, { status });
    const result = await search({});
    expect(names(result)).toEqual(['Alpha AC', 'Zeta AC']);
    expect(result).toMatchObject({ page: 1, hasMore: false });
    expect(result.items[0]).toMatchObject({ distanceMeters: null, saved: false, rating: { average: null, count: 0 }, areaIds: [area('bekasi')] });
  });

  it('filters by category and by city served', async () => {
    const massage = await business('Calm Massage City', { categorySlug: 'massage' });
    const jakarta = await business('Jakarta Massage City', { categorySlug: 'massage', areaSlugs: ['jakarta'] });
    const byCategory = await search({ q: `${tag} `, categoryId: category('massage') });
    expect(byCategory.items.map((c) => c.id).sort()).toEqual([massage, jakarta].sort());
    expect(names(await search({ categoryId: category('massage'), areaIds: area('jakarta') }))).toEqual(['Jakarta Massage City']);
    expect((await search({ categoryId: category('massage'), areaIds: `${area('jakarta')},${area('bekasi')}` })).items).toHaveLength(2);
  });

  it('matches service titles (active ones) as well as names; the text’s own % and _ match only themselves', async () => {
    const cleaner = await business('Bersih Abadi');
    await service(cleaner, `Deep ${tag}clean`);
    const paused = await business('Paused Only');
    await service(paused, `Old ${tag}polish`, 'paused');
    const svc = await search({ q: `${tag}clean` });
    expect(names(svc)).toEqual(['Bersih Abadi']);
    expect(svc.items[0]?.serviceTypes).toEqual(['standard']);
    expect((await search({ q: `${tag}polish` })).items).toEqual([]);
    expect((await search({ q: `${tag}%` })).items).toEqual([]);
    expect((await search({ q: `${tag}_lean` })).items).toEqual([]);
  });

  it('DS-01: from a saved address, nearest first with the distance in metres', async () => {
    const far = await business('Distance Far', { lat: -6.3, lng: 106.99 });
    const near = await business('Distance Near', { lat: -6.2349, lng: 106.9935 });
    const ana = await customerWithHome();
    const result = await search({ q: `${tag} Distance`, addressId: ana.addressId }, ana.auth);
    expect(result.items.map((c) => c.id)).toEqual([near, far]);
    const [m1, m2] = result.items.map((c) => c.distanceMeters!);
    expect(Math.abs(m1! - 110)).toBeLessThan(5);
    expect(Math.abs(m2! - 7240)).toBeLessThan(50);
  });

  it('15.2: the Distance filter keeps providers near the picked address, and the count says how many match', async () => {
    await business('Radius Far', { lat: -6.3, lng: 106.99 });
    const near = await business('Radius Near', { lat: -6.2349, lng: 106.9935 });
    const ana = await customerWithHome();
    const within = await search({ q: `${tag} Radius`, addressId: ana.addressId, maxKm: '5' }, ana.auth);
    expect([within.items.map((c) => c.id), within.total]).toEqual([[near], 1]);
    // Its labels ("Available today", "From 10:30") are on its own clock.
    expect(within.items[0]?.timeZone).toBe('Asia/Jakarta');
    expect((await search({ q: `${tag} Radius`, addressId: ana.addressId }, ana.auth)).total).toBe(2);
    expect((await search({ q: `${tag} Radius`, sort: 'rating' })).items).toHaveLength(2);
  });

  it("refuses an address that isn't the customer's own, and a guest's", async () => {
    const ana = await customerWithHome();
    const budi = await account('customer');
    expect(errorCode((await http().get('/providers').query({ addressId: ana.addressId }).set('authorization', budi.auth).expect(404)).body)).toBe('NOT_FOUND');
    await http().get('/providers').query({ addressId: ana.addressId }).expect(404);
    expect(errorCode((await http().get('/providers').query({ areaIds: 'bekasi' }).expect(400)).body)).toBe('VALIDATION_FAILED');
  });

  it('a bad token is refused on open routes too (the app refreshes it)', async () => {
    await http().get('/providers').set('authorization', 'Bearer not-a-token').expect(401);
  });

  describe('public profile', () => {
    const readyPhoto = async (orgId: string, purpose: 'provider_photo' | 'qris_code') => {
      const id = newId();
      await prisma.mediaFile.create({
        data: {
          id,
          ownerId: newId(),
          purpose,
          status: 'ready',
          contentType: 'image/webp',
          size: 1000,
          objectKey: `media/${id}/full.webp`,
          thumbnailKey: `media/${id}/thumb.webp`,
          subjectType: 'provider',
          subjectId: orgId,
          createdAt: new Date(),
          readyAt: new Date(),
        },
      });
      return id;
    };

    it('DS-05, DS-09: active services, ready photos, turned-on links; no address, no distance', async () => {
      const org = await business('Profile AC');
      const lead = await readyPhoto(org, 'provider_photo');
      const qris = await readyPhoto(org, 'qris_code');
      await prisma.providerPhoto.createMany({ data: [{ orgId: org, mediaId: lead, kind: 'gallery', position: 0 }, { orgId: org, mediaId: qris, kind: 'gallery', position: 1 }] });
      await prisma.providerOrg.update({
        where: { id: org },
        data: { specialties: ['AC servicing', 'Install'], links: { website: { value: 'https://cool.id', on: true }, instagram: { value: 'coolac', on: false } } },
      });
      await service(org, 'AC cleaning');
      await service(org, 'AC repair', 'paused');
      await prisma.providerMember.createMany({
        data: [
          { id: newId(), orgId: org, userId: newId(), role: 'operator', joinedAt: new Date() },
          { id: newId(), orgId: org, userId: newId(), role: 'admin', joinedAt: new Date() },
          { id: newId(), orgId: org, userId: newId(), role: 'operator', joinedAt: new Date(), removedAt: new Date() },
        ],
      });

      const profile = PublicProviderProfile.parse((await http().get(`/providers/${org}`).expect(200)).body);
      expect(profile.teamSize).toBe(1);
      expect(profile.memberSince).not.toBeNull();
      expect(profile.services.map((s) => s.title)).toEqual(['AC cleaning']);
      expect(profile.photos.gallery.map((p) => p.id)).toEqual([lead]);
      expect(profile).toMatchObject({ cityAreaId: area('bekasi'), specialties: ['AC servicing', 'Install'], jobsDone: 0, onTimeRate: null });
      expect(profile.links).toEqual({ website: 'https://cool.id', instagram: null, facebook: null, googleMaps: null });
      expect(profile).toMatchObject({ distanceMeters: null, servesAddress: null, saved: false, rating: { average: null, count: 0 } });
      expect(JSON.stringify(profile)).not.toContain(qris);
    });

    it('Jobs done counts Completed bookings; On-time rate the trips that reached the job unflagged (owner decided 2027-02-13)', async () => {
      const org = await business('Stats AC');
      const other = await business('Other stats AC');
      const at = new Date(Date.now() - 2 * 86_400_000);
      const booking = async (orgId: string, status: 'completed' | 'cancelled') => {
        const id = newId();
        await prisma.booking.create({
          data: {
            id,
            referenceNo: `SRN-98${String(Math.floor(Math.random() * 100)).padStart(2, '0')}-${String(10_000 + Math.floor(Math.random() * 90_000))}`,
            type: 'standard',
            customerId: newId(),
            orgId,
            listingId: newId(),
            serviceTitle: 'AC cleaning',
            quantity: 1,
            unitPrice: 150_000,
            total: 150_000n,
            scheduledAt: at,
            endsAt: new Date(at.getTime() + 3_600_000),
            allDay: false,
            addressText: 'Jl. Melati 12, Bekasi',
            addressLat: -6.241,
            addressLng: 106.992,
            status,
            adminFee: 5_000,
            adminFeeWaived: true,
            submittedAt: new Date(at.getTime() - 86_400_000),
            version: 6,
            updatedAt: at,
          },
        });
        return id;
      };
      const trip = async (orgId: string, endedAs: 'on_progress' | 'cancelled', late: boolean) =>
        prisma.trackingSession.create({
          data: {
            id: newId(),
            bookingId: await booking(orgId, endedAs === 'on_progress' ? 'completed' : 'cancelled'),
            orgId,
            customerId: newId(),
            operatorMemberId: newId(),
            operatorUserId: newId(),
            destLat: -6.241,
            destLng: 106.992,
            startedAt: at,
            endedAt: new Date(at.getTime() + 1_800_000),
            endedAs,
            startsAt: at,
            lateAt: new Date(at.getTime() + 1_800_000),
            lateNotifiedAt: late ? new Date(at.getTime() + 1_800_000) : null,
          },
        });
      await trip(org, 'on_progress', false);
      await trip(org, 'on_progress', true);
      await trip(org, 'on_progress', false);
      await trip(org, 'cancelled', false);
      await booking(org, 'completed');
      await trip(other, 'on_progress', true);

      const profile = PublicProviderProfile.parse((await http().get(`/providers/${org}`).expect(200)).body);
      expect(profile).toMatchObject({ jobsDone: 4, onTimeRate: 66 });
    });

    it('DS-08: 404 unless live, even by direct link', async () => {
      for (const status of ['draft', 'in_review', 'changes_requested', 'rejected', 'suspended'] as const) {
        const id = await business(`Hidden profile ${status}`, { status });
        expect(errorCode((await http().get(`/providers/${id}`).expect(404)).body)).toBe('NOT_FOUND');
      }
      await http().get(`/providers/${newId()}`).expect(404);
    });

    it('out of area: an address outside the provider’s cities blocks Book now', async () => {
      const bekasi = await business('Serves Bekasi', { lat: -6.2349, lng: 106.9935 });
      const jakartaOnly = await business('Serves Jakarta', { areaSlugs: ['jakarta'] });
      const ana = await customerWithHome();
      const inArea = PublicProviderProfile.parse((await http().get(`/providers/${bekasi}`).query({ addressId: ana.addressId }).set('authorization', ana.auth).expect(200)).body);
      expect(inArea.servesAddress).toBe(true);
      expect(Math.abs(inArea.distanceMeters! - 110)).toBeLessThan(5);
      const outside = PublicProviderProfile.parse((await http().get(`/providers/${jakartaOnly}`).query({ addressId: ana.addressId }).set('authorization', ana.auth).expect(200)).body);
      expect(outside.servesAddress).toBe(false);
      // An address in Jakarta (Monas): outside Kota Bekasi, so a Bekasi provider doesn't serve it.
      const budi = await customerWithHome({ label: 'Office', address: 'Monas, Jakarta', lat: -6.1754, lng: 106.8272 });
      expect((await http().get(`/providers/${bekasi}`).query({ addressId: budi.addressId }).set('authorization', budi.auth).expect(200)).body.servesAddress).toBe(false);
    });
  });

  it('suggests categories, service titles and names of live providers', async () => {
    const live = await business('Suggest Live');
    await service(live, `Sofa ${tag}wash`);
    const draft = await business('Suggest Draft', { status: 'draft' });
    await service(draft, `Car ${tag}wash`);
    const result = ProviderSuggestions.parse((await http().get('/providers/suggestions').query({ q: `${tag}wash` }).expect(200)).body);
    expect(result).toEqual({ categoryIds: [], services: [`Sofa ${tag}wash`], providers: [] });
    expect(ProviderSuggestions.parse((await http().get('/providers/suggestions').query({ q: `${tag} Suggest` }).expect(200)).body).providers.map((p) => p.id)).toEqual([live]);
    expect(ProviderSuggestions.parse((await http().get('/providers/suggestions').query({ q: 'massa' }).expect(200)).body).categoryIds).toEqual([category('massage')]);
  });

  it('saved providers: customers save live ones, see them first-newest, and unsave', async () => {
    const a = await business('Saved A');
    const b = await business('Saved B');
    const draft = await business('Saved Draft', { status: 'draft' });
    const ana = await account('customer');
    const staff = await account('staff');

    await http().put(`/providers/${a}/saved`).expect(401);
    await http().put(`/providers/${a}/saved`).set('authorization', staff.auth).expect(403);
    await http().put(`/providers/${draft}/saved`).set('authorization', ana.auth).expect(404);
    await http().put(`/providers/${a}/saved`).set('authorization', ana.auth).expect(204);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await http().put(`/providers/${b}/saved`).set('authorization', ana.auth).expect(204);
    await http().put(`/providers/${b}/saved`).set('authorization', ana.auth).expect(204);

    const saved = z.array(ProviderCard).parse((await http().get('/providers/saved').set('authorization', ana.auth).expect(200)).body);
    expect(saved.map((c) => [c.id, c.saved])).toEqual([
      [b, true],
      [a, true],
    ]);
    expect((await search({ q: `${tag} Saved` }, ana.auth)).items.map((c) => c.saved)).toEqual([true, true]);

    await prisma.providerOrg.update({ where: { id: a }, data: { status: 'suspended', suspendedReason: 'Test suspension', suspendedAt: new Date() } });
    expect(z.array(ProviderCard).parse((await http().get('/providers/saved').set('authorization', ana.auth).expect(200)).body).map((c) => c.id)).toEqual([b]);
    await http().delete(`/providers/${a}/saved`).set('authorization', ana.auth).expect(204);
    await http().delete(`/providers/${b}/saved`).set('authorization', ana.auth).expect(204);
    expect((await http().get('/providers/saved').set('authorization', ana.auth).expect(200)).body).toEqual([]);
  });
});
