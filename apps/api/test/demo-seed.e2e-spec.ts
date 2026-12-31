import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { Category, ProviderAvailability, PublicProviderProfile } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { inProcessSteps, seedDemoProviders } from '../src/demo-seed/seed-demo-providers.js';
import { VERIFICATION_SENDER } from '../src/modules/identity/application/ports/verification-sender.port.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { FakeVerificationSender } from './fakes/identity.fakes.js';

// Requires Postgres (migrated), Redis and the MinIO from `pnpm infra:up`, with S3_* in apps/api/.env.
//
// The demo seed (`node dist/demo-seed-cli.js`, staging only) makes two live sample providers through the
// same HTTP steps a real Owner takes, then approves them as the "Demo seed" admin.

describe('Demo seed: two live sample providers (e2e)', () => {
  let app: INestApplication<App>;
  let baseUrl: string;
  const sender = new FakeVerificationSender();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(VERIFICATION_SENDER)
      .useValue(sender)
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  const phone = () => `+62811${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
  const owners = { ac: { phone: phone(), password: 'demo-owner-password-ac' }, massage: { phone: phone(), password: 'demo-owner-password-ms' } };
  const seed = () => seedDemoProviders({ baseUrl, owners, codeFor: (to) => sender.lastCodeTo(to)!, ...inProcessSteps(app) });

  it('makes an AC and a Massage provider that customers can find, open and book', async () => {
    const results = await seed();
    expect(results.map((r) => [r.key, r.created, r.status])).toEqual([
      ['ac', true, 'live'],
      ['massage', true, 'live'],
    ]);

    const categories = z.array(Category).parse((await request(app.getHttpServer()).get('/categories').expect(200)).body);
    for (const { orgId, key } of results) {
      const profile = PublicProviderProfile.parse((await request(app.getHttpServer()).get(`/providers/${orgId}`).expect(200)).body);
      expect(categories.find((c) => c.id === profile.categoryId)?.slug).toBe(key);
      expect(profile.services.length).toBeGreaterThanOrEqual(2);
      expect(profile.photos.profile).not.toBeNull();
      expect(profile.photos.gallery.length).toBeGreaterThanOrEqual(3);
      expect(profile.cityAreaId).not.toBeNull();
      const days = ProviderAvailability.parse((await request(app.getHttpServer()).get(`/providers/${orgId}/availability`).query({ days: '7' }).expect(200)).body).days;
      expect(days.some((d) => d.slots.length > 0)).toBe(true);
    }

    // The Owners can log in with the logins they were given (to act as the business).
    for (const login of Object.values(owners)) await request(app.getHttpServer()).post('/auth/staff/log-in').send(login).expect(200);
  });

  it('a second run changes nothing and reports the providers already there', async () => {
    const prisma = app.get(PrismaService);
    const before = await prisma.providerOrg.count();
    const again = await seed();
    expect(again.map((r) => [r.key, r.created, r.status])).toEqual([
      ['ac', false, 'live'],
      ['massage', false, 'live'],
    ]);
    expect(await prisma.providerOrg.count()).toBe(before);
  });
});
