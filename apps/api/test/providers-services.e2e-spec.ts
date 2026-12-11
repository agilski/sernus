import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, Category, ProviderBusiness, ProviderListing, SetupChecklist, type ProviderMemberRole } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { LISTING_REPOSITORY, type ListingRepository } from '../src/modules/catalog/application/ports/listing.repository.js';
import { newId } from '../src/shared/domain/id.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis: `pnpm infra:up` and `pnpm db:migrate` from the repo root.

const errorCode = (body: unknown) => ApiError.parse(body).error.code;
const Listings = z.array(ProviderListing);

const standard = { serviceType: 'standard', title: 'AC cleaning', price: 150000, duration: { kind: 'hours', hours: 2 }, maxQuantity: 10 };
const quote = {
  serviceType: 'quote',
  title: 'New building AC setup',
  description: 'Supply and install split or cassette units.',
  priceFrom: 5000000,
  minimumNoticeDays: 7,
  duration: { kind: 'full_day' },
  deposit: { percent: 30, refundTerms: 'Refunded in full if cancelled at least 7 days before the start.' },
};

describe('Provider services (e2e, roadmap 3.4)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let acId: string;
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind('staff').withPhone(`+62815${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  /** A draft business with its category set, an Owner and an Operator. */
  const team = async ({ category = true } = {}) => {
    const owner = await account();
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    if (category) await http().put('/provider/profile/basics').set('authorization', owner.auth).send({ name: 'AC Teknik Jaya', categoryId: acId }).expect(200);
    const member = async (role: ProviderMemberRole) => {
      const staff = await account();
      await prisma.providerMember.create({ data: { id: newId(), orgId, userId: staff.userId, role, joinedAt: new Date() } });
      return staff;
    };
    return { orgId, owner, operator: await member('operator') };
  };

  const add = (auth: string, body: object) => http().post('/provider/services').set('authorization', auth).send(body);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    acId = z.array(Category).parse((await http().get('/categories').expect(200)).body).find((c) => c.slug === 'ac')!.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('adds both kinds of service; step 3 ticks off; every member sees them', async () => {
    const { owner, operator } = await team();
    const first = ProviderListing.parse((await add(owner.auth, standard).expect(201)).body);
    expect(first).toMatchObject({ status: 'active', serviceType: 'standard', price: 150000, description: null });
    const second = ProviderListing.parse((await add(owner.auth, quote).expect(201)).body);
    expect(second).toMatchObject({ serviceType: 'quote', priceFrom: 5000000, deposit: { percent: 30 } });

    const listed = Listings.parse((await http().get('/provider/services').set('authorization', operator.auth).expect(200)).body);
    expect(listed.map((l) => l.id)).toEqual([first.id, second.id]);
    const checklist = SetupChecklist.parse((await http().get('/provider/setup').set('authorization', owner.auth).expect(200)).body);
    expect(checklist.steps.find((s) => s.key === 'services')?.done).toBe(true);
    expect((await add(operator.auth, standard)).status).toBe(403);
  });

  it('needs the business’s category first', async () => {
    const { owner } = await team({ category: false });
    expect(errorCode((await add(owner.auth, standard).expect(422)).body)).toBe('LISTING_NEEDS_CATEGORY');
  });

  it('edits, pauses and resumes; the type can’t change; bad prices are refused', async () => {
    const { owner } = await team();
    const { id } = ProviderListing.parse((await add(owner.auth, standard).expect(201)).body);
    const edited = await http().put(`/provider/services/${id}`).set('authorization', owner.auth).send({ ...standard, price: 175000 }).expect(200);
    expect(ProviderListing.parse(edited.body)).toMatchObject({ price: 175000 });
    expect(ProviderListing.parse((await http().post(`/provider/services/${id}/pause`).set('authorization', owner.auth).expect(200)).body).status).toBe('paused');
    expect(ProviderListing.parse((await http().post(`/provider/services/${id}/resume`).set('authorization', owner.auth).expect(200)).body).status).toBe('active');

    const retyped = await http().put(`/provider/services/${id}`).set('authorization', owner.auth).send(quote).expect(422);
    expect(errorCode(retyped.body)).toBe('SERVICE_TYPE_LOCKED');
    await add(owner.auth, { ...standard, price: 1500.5 }).expect(400);
  });

  it('every change goes to the outbox as ListingChanged', async () => {
    const { owner } = await team();
    const { id } = ProviderListing.parse((await add(owner.auth, standard).expect(201)).body);
    await http().put(`/provider/services/${id}`).set('authorization', owner.auth).send({ ...standard, price: 175000 }).expect(200);
    const events = await prisma.outboxEvent.findMany({ where: { type: 'ListingChanged' }, orderBy: { occurredAt: 'asc' } });
    const mine = events.map((e) => e.payload as { listingId: string; change: string; priceChanged?: boolean }).filter((p) => p.listingId === id);
    expect(mine.map((p) => [p.change, p.priceChanged ?? null])).toEqual([
      ['created', null],
      ['updated', true],
    ]);
  });

  it('OB-04: the last service stays; with two, one can go', async () => {
    const { owner } = await team();
    const first = ProviderListing.parse((await add(owner.auth, standard).expect(201)).body);
    expect(errorCode((await http().delete(`/provider/services/${first.id}`).set('authorization', owner.auth).expect(422)).body)).toBe('LAST_LISTING');
    const second = ProviderListing.parse((await add(owner.auth, quote).expect(201)).body);
    await http().delete(`/provider/services/${first.id}`).set('authorization', owner.auth).expect(204);
    expect(Listings.parse((await http().get('/provider/services').set('authorization', owner.auth).expect(200)).body).map((l) => l.id)).toEqual([second.id]);
    await http().put(`/provider/services/${first.id}`).set('authorization', owner.auth).send(standard).expect(404);
  });

  it('a delete waits for another one on the same business, so the last service stays', async () => {
    const { orgId, owner } = await team();
    const a = ProviderListing.parse((await add(owner.auth, standard).expect(201)).body);
    const b = ProviderListing.parse((await add(owner.auth, quote).expect(201)).body);
    const repository = app.get<ListingRepository>(LISTING_REPOSITORY);
    const listingB = (await repository.get(orgId, b.id))!;
    listingB.remove(new Date());

    let second: Promise<string> | undefined;
    // Another delete holds the business's lock and removes A; B's delete must wait and then see it.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(3400001::int, hashtext(${orgId}))`;
      await tx.serviceListing.update({ where: { id: a.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
      second = repository.remove(listingB);
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(await second).toBe('last');
    expect(await prisma.serviceListing.findMany({ where: { orgId, deletedAt: null }, select: { id: true } })).toEqual([{ id: b.id }]);
  });

  it('another business’s service is not found', async () => {
    const mine = await team();
    const theirs = await team();
    const { id } = ProviderListing.parse((await add(theirs.owner.auth, standard).expect(201)).body);
    await http().put(`/provider/services/${id}`).set('authorization', mine.owner.auth).send(standard).expect(404);
    await http().post(`/provider/services/${id}/pause`).set('authorization', mine.owner.auth).expect(404);
  });

  it('nothing changes while Sernus reviews the business', async () => {
    const { orgId, owner } = await team();
    const { id } = ProviderListing.parse((await add(owner.auth, standard).expect(201)).body);
    await prisma.providerOrg.update({ where: { id: orgId }, data: { status: 'in_review', submittedAt: new Date() } });
    expect(errorCode((await add(owner.auth, quote).expect(422)).body)).toBe('BUSINESS_LOCKED');
    expect(errorCode((await http().post(`/provider/services/${id}/pause`).set('authorization', owner.auth).expect(422)).body)).toBe('BUSINESS_LOCKED');
  });
});
