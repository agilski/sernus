import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, AuthSession, ProviderBusiness, SetupChecklist, SignUpResponse } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { VERIFICATION_SENDER } from '../src/modules/identity/application/ports/verification-sender.port.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from '../src/modules/providers/application/ports/provider-org.repository.js';
import { ProviderOrg } from '../src/modules/providers/domain/provider-org.js';
import { newId } from '../src/shared/domain/id.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { FakeVerificationSender } from './fakes/identity.fakes.js';

// Requires Postgres (migrated) and Redis: `pnpm infra:up` and `pnpm db:migrate` from the repo root.

const newPhone = () => {
  const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
  return { typed: `0813-${digits}`, e164: `+62813${digits}` };
};

const errorCode = (body: unknown) => ApiError.parse(body).error.code;

describe('Owner sign-up and draft business (e2e, roadmap 3.2)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sender = new FakeVerificationSender();
  const http = () => request(app.getHttpServer());

  /** Signs up an account of the kind, verifies its phone and returns the session's bearer header. */
  const signedUp = async (kind: 'customer' | 'staff', phone = newPhone()) => {
    const signUp = await http()
      .post(`/auth/${kind}/sign-up`)
      .send({
        name: 'Budi Santoso',
        phone: phone.typed,
        email: `budi.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.com`,
        password: 'secret-pass',
        acceptTerms: true,
      });
    expect(signUp.status).toBe(201);
    const { verificationToken } = SignUpResponse.parse(signUp.body);
    const verified = await http()
      .post('/auth/phone-verification/verify')
      .send({ verificationToken, code: sender.lastCodeTo(phone.e164) });
    expect(verified.status).toBe(200);
    const session = AuthSession.parse(verified.body);
    return { userId: session.userId, auth: `Bearer ${session.accessToken}`, phone };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(VERIFICATION_SENDER)
      .useValue(sender)
      // Rate limits have their own tests; every request here comes from one address.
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

  it('OB-01: a new staff account starts a draft business and becomes its Owner', async () => {
    const owner = await signedUp('staff');
    const before = await http().get('/provider/business').set('authorization', owner.auth);
    expect(before.status).toBe(403);
    expect(errorCode(before.body)).toBe('NOT_A_MEMBER');

    const started = await http().post('/provider/business').set('authorization', owner.auth);
    expect(started.status).toBe(201);
    const business = ProviderBusiness.parse(started.body);
    expect(business).toMatchObject({ name: null, status: 'draft', categoryId: null, role: 'owner' });

    const read = await http().get('/provider/business').set('authorization', owner.auth);
    expect(read.status).toBe(200);
    expect(ProviderBusiness.parse(read.body)).toEqual(business);
  });

  it('the setup checklist lists the 9 steps, 5 required, none done yet', async () => {
    const owner = await signedUp('staff');
    await http().post('/provider/business').set('authorization', owner.auth).expect(201);
    const res = await http().get('/provider/setup').set('authorization', owner.auth);
    expect(res.status).toBe(200);
    const checklist = SetupChecklist.parse(res.body);
    expect(checklist.steps).toHaveLength(9);
    expect(checklist.steps.every((step) => !step.done)).toBe(true);
    expect(checklist).toMatchObject({ requiredLeft: 5, canSubmit: false });
  });

  it('a staff account already in a team cannot start another business', async () => {
    const owner = await signedUp('staff');
    await http().post('/provider/business').set('authorization', owner.auth).expect(201);
    const again = await http().post('/provider/business').set('authorization', owner.auth);
    expect(again.status).toBe(422);
    expect(errorCode(again.body)).toBe('ALREADY_IN_TEAM');
  });

  it('two starts at once make one business (one active team per account)', async () => {
    const owner = await signedUp('staff');
    const results = await Promise.all([1, 2, 3].map(() => http().post('/provider/business').set('authorization', owner.auth)));
    expect(results.map((res) => res.status).toSorted((a, b) => a - b)).toEqual([201, 422, 422]);
    expect(await prisma.providerMember.count({ where: { userId: owner.userId } })).toBe(1);
  });

  it('the database keeps one active team per account even when the in-app check is passed', async () => {
    const owner = await signedUp('staff');
    const repository = app.get<ProviderOrgRepository>(PROVIDER_ORG_REPOSITORY);
    const start = () => {
      const { org, owner: member } = ProviderOrg.start({ orgId: newId(), memberId: newId(), userId: owner.userId, now: new Date() });
      return repository.start(org, member);
    };
    expect(await start()).toBe(true);
    expect(await start()).toBe(false);
    expect(await prisma.providerOrg.count({ where: { members: { some: { userId: owner.userId } } } })).toBe(1);
  });

  it('a customer account cannot start a business', async () => {
    const customer = await signedUp('customer');
    const res = await http().post('/provider/business').set('authorization', customer.auth);
    expect(res.status).toBe(403);
  });

  it('a phone with a customer account can still sign up as staff (separate accounts)', async () => {
    const customer = await signedUp('customer');
    const owner = await signedUp('staff', customer.phone);
    expect(owner.userId).not.toBe(customer.userId);
    await http().post('/provider/business').set('authorization', owner.auth).expect(201);
  });

  it('an operator sees the business but not the setup checklist', async () => {
    const owner = await signedUp('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth)).body);
    // Invites come with roadmap 3.6: add the operator's membership directly.
    const operator = await signedUp('staff');
    await prisma.providerMember.create({ data: { id: newId(), orgId, userId: operator.userId, role: 'operator', joinedAt: new Date() } });

    const business = await http().get('/provider/business').set('authorization', operator.auth);
    expect(business.status).toBe(200);
    expect(ProviderBusiness.parse(business.body)).toMatchObject({ id: orgId, role: 'operator' });
    expect((await http().get('/provider/setup').set('authorization', operator.auth)).status).toBe(403);
  });

  it('a removed member loses access at once', async () => {
    const owner = await signedUp('staff');
    await http().post('/provider/business').set('authorization', owner.auth).expect(201);
    await prisma.providerMember.updateMany({ where: { userId: owner.userId }, data: { removedAt: new Date() } });
    const res = await http().get('/provider/business').set('authorization', owner.auth);
    expect(res.status).toBe(403);
    expect(errorCode(res.body)).toBe('NOT_A_MEMBER');
    // …and, out of every team, can start a business again.
    await http().post('/provider/business').set('authorization', owner.auth).expect(201);
  });
});
