import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AdminProviderReview, AdminProviderSummary, ApiError, AuthSession, MediaUpload, ProviderBusiness, ProviderPaymentMethod, RejectedPaymentMethod } from '@sernus/contracts';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { CreateAdminUseCase } from '../src/modules/identity/application/create-admin.use-case.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { ProviderPaymentDetails } from '../src/modules/providers/application/payment-details.js';
import { newId } from '../src/shared/domain/id.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated), Redis and the bucket from `pnpm infra:up`.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const PaymentMethods = z.array(ProviderPaymentMethod);
const PASSWORD = 'a-long-admin-pass';
const NOTE = 'The holder is a different person';
const png = () => sharp({ create: { width: 600, height: 400, channels: 3, background: { r: 156, g: 201, b: 198 } } }).png().toBuffer();

describe('Payment method re-review (e2e, roadmap 13.3)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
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

  const account = async () => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind('staff').withPhone(`+62816${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  const sernusAdmin = async () => {
    const email = `admin.${Date.now()}.${Math.floor(Math.random() * 1e6)}@sernus.id`;
    const { adminId } = await app.get(CreateAdminUseCase).execute({ email, name: 'Reviewer', password: PASSWORD });
    const session = AuthSession.parse((await http().post('/auth/admin/log-in').send({ email, password: PASSWORD }).expect(200)).body);
    return { adminId, auth: `Bearer ${session.accessToken}` };
  };

  const send = (method: 'post' | 'put' | 'get', path: string, auth: string, body?: object) => {
    const r = http()[method](path).set('authorization', auth).set('idempotency-key', newId());
    return body ? r.send(body) : r;
  };

  const upload = async (auth: string) => {
    const body = await png();
    const ask = await http().post('/media/uploads').set('authorization', auth).send({ purpose: 'qris_code', contentType: 'image/png', size: body.length }).expect(201);
    const form = MediaUpload.parse(ask.body);
    const data = new FormData();
    for (const [key, value] of Object.entries(form.fields)) data.append(key, value);
    data.append('file', new Blob([Uint8Array.from(body)]));
    expect((await fetch(form.url, { method: 'POST', body: data })).ok).toBe(true);
    await http().post(`/media/${form.mediaId}/confirm`).set('authorization', auth).expect(200);
    return form.mediaId;
  };

  /** A business whose main account was added during setup, then approved by Sernus (live). */
  const liveBusiness = async () => {
    const owner = await account();
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    await send('post', '/provider/payment-methods/bank-accounts', owner.auth, { bank: 'bca', accountNumber: '1234567890', accountHolder: 'Budi Santoso' }).expect(201);
    await prisma.providerOrg.update({ where: { id: orgId }, data: { name: `Pay ${orgId.slice(-6)}`, status: 'live', submittedAt: new Date(), approvedAt: new Date() } });
    const operator = await account();
    await prisma.providerMember.create({ data: { id: newId(), orgId, userId: operator.userId, role: 'operator', joinedAt: new Date() } });
    return { orgId, owner, operator };
  };

  it('a new account waits while the old main stays; Sernus approves it; a new QRIS waits, then Sernus rejects it and the team reads why', async () => {
    const { orgId, owner, operator } = await liveBusiness();
    const sernus = await sernusAdmin();
    const details = () => app.get(ProviderPaymentDetails).detailsOf(orgId);

    const added = PaymentMethods.parse((await send('post', '/provider/payment-methods/bank-accounts', owner.auth, { bank: 'mandiri', accountNumber: '5550001111', accountHolder: 'Budi Santoso' }).expect(201)).body);
    const waiting = added.find((m) => m.review === 'pending')!;
    expect(waiting).toMatchObject({ kind: 'bank', isMain: false });
    expect(errorOf((await send('post', `/provider/payment-methods/${waiting.id}/main`, owner.auth).expect(422)).body).code).toBe('PAYMENT_METHOD_PENDING');
    expect((await details()).bank).toMatchObject({ bank: 'bca', accountNumber: '1234567890' });

    // S01: the Payment review tab; only Sernus decides.
    const tab = z.array(AdminProviderSummary).parse((await send('get', '/admin/providers?status=payment_review', sernus.auth).expect(200)).body);
    expect(tab.find((p) => p.id === orgId)?.pendingPaymentMethods).toBe(1);
    await send('post', `/admin/providers/${orgId}/payment-methods/${waiting.id}/approve`, owner.auth).expect(403);

    const approved = AdminProviderReview.parse((await send('post', `/admin/providers/${orgId}/payment-methods/${waiting.id}/approve`, sernus.auth).expect(200)).body);
    expect(approved.paymentMethods.find((m) => m.id === waiting.id)).toMatchObject({ review: 'approved', accountNumberLast4: '1111', isMain: false });
    expect(errorOf((await send('post', `/admin/providers/${orgId}/payment-methods/${waiting.id}/approve`, sernus.auth).expect(422)).body).code).toBe('PAYMENT_METHOD_NOT_PENDING');
    await send('post', `/provider/payment-methods/${waiting.id}/main`, owner.auth).expect(200);
    expect((await details()).bank).toMatchObject({ bank: 'mandiri' });

    // A QRIS once live waits and is never given to customers.
    const image = await upload(owner.auth);
    const withQris = PaymentMethods.parse((await send('put', '/provider/payment-methods/qris', owner.auth, { mediaId: image }).expect(200)).body);
    const qris = withQris.find((m) => m.kind === 'qris')!;
    expect(qris.review).toBe('pending');
    expect((await details()).qris).toBeNull();

    await send('post', `/admin/providers/${orgId}/payment-methods/${qris.id}/reject`, sernus.auth, { reason: 'qris_unreadable', note: NOTE }).expect(200);
    expect(PaymentMethods.parse((await send('get', '/provider/payment-methods', owner.auth).expect(200)).body).map((m) => m.kind)).toEqual(['bank', 'bank']);
    expect(await prisma.mediaFile.count({ where: { id: image } })).toBe(0);

    // Every member reads what Sernus said.
    const recent = z.array(RejectedPaymentMethod).parse((await send('get', '/provider/payment-methods/rejected', operator.auth).expect(200)).body);
    expect(recent).toEqual([{ id: expect.any(String), kind: 'qris', bank: null, accountNumberLast4: null, reason: 'qris_unreadable', note: NOTE, at: expect.any(String) }]);

    // Logged with ids and codes; the note stays off the outbox and the admin log.
    const log = await prisma.adminAuditEntry.findMany({ where: { targetId: orgId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    expect(log.map((e) => [e.action, e.details])).toEqual([
      ['provider.payment_method_approved', { methodId: waiting.id, kind: 'bank' }],
      ['provider.payment_method_rejected', { methodId: qris.id, kind: 'qris', reason: 'qris_unreadable' }],
    ]);
    const events = await prisma.outboxEvent.findMany({ where: { type: { in: ['PaymentMethodApproved', 'PaymentMethodRejected'] }, payload: { path: ['orgId'], equals: orgId } } });
    expect(events.map((e) => e.type).sort()).toEqual(['PaymentMethodApproved', 'PaymentMethodRejected']);
    expect(JSON.stringify(events.map((e) => e.payload))).not.toContain(NOTE);
  });
});
