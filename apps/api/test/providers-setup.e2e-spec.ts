import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  ApiError,
  Area,
  Category,
  MediaUpload,
  MediaView,
  ProviderBusiness,
  ProviderPaymentMethod,
  ProviderProfile,
  SetupChecklist,
  type MediaPurpose,
  type ProviderMemberRole,
} from '@sernus/contracts';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from '../src/modules/providers/application/ports/provider-org.repository.js';
import { newId } from '../src/shared/domain/id.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated), Redis and the MinIO from `pnpm infra:up`, with S3_* in apps/api/.env.

const errorCode = (body: unknown) => ApiError.parse(body).error.code;
const PaymentMethods = z.array(ProviderPaymentMethod);
const png = () => sharp({ create: { width: 600, height: 400, channels: 3, background: { r: 156, g: 201, b: 198 } } }).png().toBuffer();

describe('Provider setup steps (e2e, roadmap 3.3)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let categories: Category[];
  let areas: Area[];
  const http = () => request(app.getHttpServer());
  const category = (slug: string) => categories.find((c) => c.slug === slug)!.id;
  const area = (slug: string) => areas.find((a) => a.slug === slug)!.id;

  const account = async (kind: 'customer' | 'staff') => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62814${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  /** A new draft business with an Owner, an Admin and an Operator. */
  const team = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const member = async (role: ProviderMemberRole) => {
      const staff = await account('staff');
      // Invites come with roadmap 3.6: add the membership directly.
      await prisma.providerMember.create({ data: { id: newId(), orgId, userId: staff.userId, role, joinedAt: new Date() } });
      return staff;
    };
    return { orgId, owner, admin: await member('admin'), operator: await member('operator') };
  };

  /** Asks, uploads and confirms a PNG; returns its media id. */
  const upload = async (auth: string, purpose: MediaPurpose) => {
    const body = await png();
    const ask = await http().post('/media/uploads').set('authorization', auth).send({ purpose, contentType: 'image/png', size: body.length }).expect(201);
    const form = MediaUpload.parse(ask.body);
    const data = new FormData();
    for (const [key, value] of Object.entries(form.fields)) data.append(key, value);
    data.append('file', new Blob([Uint8Array.from(body)]));
    expect((await fetch(form.url, { method: 'POST', body: data })).ok).toBe(true);
    await http().post(`/media/${form.mediaId}/confirm`).set('authorization', auth).expect(200);
    return form.mediaId;
  };

  const put = (path: string, auth: string, body: object) => http().put(`/provider/${path}`).set('authorization', auth).send(body);
  const basics = (overrides: object = {}) => ({ name: 'AC Teknik Jaya', details: 'AC specialists in Bekasi.', yearsExperience: 8, categoryId: category('ac'), ...overrides });
  const location = (overrides: object = {}) => ({ address: 'Jl. Ahmad Yani No. 1, Bekasi', lat: -6.2383, lng: 106.9756, areaIds: [area('bekasi')], ...overrides });
  const bank = (accountNumber = '1234567890') => ({ bank: 'bca', accountNumber, accountHolder: 'Budi Santoso' });
  const setStatus = (orgId: string, status: 'in_review' | 'live', approvedAt: Date | null = null) =>
    prisma.providerOrg.update({ where: { id: orgId }, data: { status, approvedAt, submittedAt: new Date() } });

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

  it('OB-02: steps 1, 2, 4 and 5 tick off the checklist; only services are left', async () => {
    const { owner, admin } = await team();
    const saved = await put('profile/basics', admin.auth, basics({ specialties: [' AC servicing ', 'Install'] })).expect(200);
    expect(ProviderProfile.parse(saved.body).specialties).toEqual(['AC servicing', 'Install']);
    await put('profile/location', admin.auth, location()).expect(200);
    await http().post('/provider/payment-methods/bank-accounts').set('authorization', owner.auth).send(bank()).expect(201);
    await put('owner-id', owner.auth, { mediaId: await upload(owner.auth, 'ktp') }).expect(200);

    const checklist = SetupChecklist.parse((await http().get('/provider/setup').set('authorization', owner.auth).expect(200)).body);
    expect(checklist.steps.filter((s) => s.done).map((s) => s.key)).toEqual(['business_basics', 'location', 'payment', 'owner_id', 'team']);
    expect(checklist).toMatchObject({ requiredLeft: 1, canSubmit: false });
  });

  it('every member reads the profile; operators can’t edit it', async () => {
    const { operator } = await team();
    const profile = ProviderProfile.parse((await http().get('/provider/profile').set('authorization', operator.auth).expect(200)).body);
    expect(profile).toMatchObject({ status: 'draft', workingHoursSaved: false, timeZone: 'Asia/Jakarta' });
    expect(profile.workingHours).toEqual([1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: '08:00', closes: '17:00' })));
    expect((await put('profile/basics', operator.auth, basics())).status).toBe(403);
  });

  it('OB-05: Other needs a suggestion; an unknown category is refused', async () => {
    const { owner } = await team();
    const missing = await put('profile/basics', owner.auth, basics({ categoryId: category('other') }));
    expect(missing.status).toBe(422);
    expect(errorCode(missing.body)).toBe('CATEGORY_SUGGESTION_REQUIRED');
    const saved = await put('profile/basics', owner.auth, basics({ categoryId: category('other'), suggestedCategory: 'Pool cleaning' })).expect(200);
    expect(ProviderProfile.parse(saved.body)).toMatchObject({ categoryId: category('other'), suggestedCategory: 'Pool cleaning' });
    expect(errorCode((await put('profile/basics', owner.auth, basics({ categoryId: newId() })).expect(422)).body)).toBe('CATEGORY_UNKNOWN');
  });

  it('only live areas can be served; a bad point or link is a validation error', async () => {
    const { owner } = await team();
    const res = await put('profile/location', owner.auth, location({ areaIds: [area('bekasi'), area('jakarta')] })).expect(422);
    expect(ApiError.parse(res.body).error).toMatchObject({ code: 'AREA_NOT_AVAILABLE', details: { areaIds: [area('jakarta')] } });
    expect(errorCode((await put('profile/location', owner.auth, location({ lat: 51.5, lng: -0.12 })).expect(400)).body)).toBe('VALIDATION_FAILED');
    await put('profile/links', owner.auth, { website: { value: 'http://acteknikjaya.id', on: true } }).expect(400);
  });

  it('photos: the team opens them, customers and other businesses can’t; photos left out are deleted', async () => {
    const { owner, admin } = await team();
    const [lead, profile, gallery] = [await upload(admin.auth, 'provider_photo'), await upload(admin.auth, 'provider_photo'), await upload(admin.auth, 'provider_photo')];
    await put('profile/photos', admin.auth, { profileMediaId: profile, galleryMediaIds: [lead, gallery] }).expect(200);
    expect(MediaView.parse((await http().get(`/media/${gallery}`).set('authorization', owner.auth).expect(200)).body).id).toBe(gallery);
    const customer = await account('customer');
    await http().get(`/media/${gallery}`).set('authorization', customer.auth).expect(404);
    const otherBusiness = await team();
    await http().get(`/media/${gallery}`).set('authorization', otherBusiness.owner.auth).expect(404);

    // The Owner keeps the admin's first gallery photo and profile photo and drops the other.
    const saved = await put('profile/photos', owner.auth, { profileMediaId: profile, galleryMediaIds: [lead] }).expect(200);
    expect(ProviderProfile.parse(saved.body).photos).toEqual({ profileMediaId: profile, galleryMediaIds: [lead] });
    expect(await prisma.mediaFile.count({ where: { id: gallery } })).toBe(0);
  });

  it('a photo someone else uploaded can’t be used', async () => {
    const { owner } = await team();
    const stranger = await team();
    const theirs = await upload(stranger.owner.auth, 'provider_photo');
    expect((await put('profile/photos', owner.auth, { profileMediaId: null, galleryMediaIds: [theirs] })).status).toBe(403);
  });

  it('working hours, closed dates and links', async () => {
    const { admin, operator } = await team();
    const hours = await put('profile/working-hours', admin.auth, { days: [{ weekday: 1, opens: '09:00', closes: '18:30' }] }).expect(200);
    expect(ProviderProfile.parse(hours.body)).toMatchObject({ workingHours: [{ weekday: 1, opens: '09:00', closes: '18:30' }], workingHoursSaved: true });

    const nextYear = `${new Date().getUTCFullYear() + 1}-01-01`;
    await http().post('/provider/profile/closed-dates').set('authorization', admin.auth).send({ date: nextYear, reason: 'New Year' }).expect(204);
    const past = await http().post('/provider/profile/closed-dates').set('authorization', admin.auth).send({ date: '2020-01-01' }).expect(422);
    expect(errorCode(past.body)).toBe('CLOSED_DATE_IN_PAST');
    const profile = ProviderProfile.parse((await http().get('/provider/profile').set('authorization', operator.auth).expect(200)).body);
    expect(profile.closedDates).toEqual([{ date: nextYear, reason: 'New Year' }]);
    await http().delete(`/provider/profile/closed-dates/${nextYear}`).set('authorization', admin.auth).expect(204);

    const links = await put('profile/links', admin.auth, { instagram: { value: '@acteknikjaya', on: true } }).expect(200);
    expect(ProviderProfile.parse(links.body).links).toEqual({ website: null, instagram: { value: 'acteknikjaya', on: true }, facebook: null, googleMaps: null });
  });

  it('payment methods: only the Owner changes them; the main account moves; a live business keeps one', async () => {
    const { orgId, owner, admin, operator } = await team();
    expect((await http().post('/provider/payment-methods/bank-accounts').set('authorization', admin.auth).send(bank())).status).toBe(403);
    const pay = (path: string) => `/provider/payment-methods${path}`;
    await http().post(pay('/bank-accounts')).set('authorization', owner.auth).send(bank()).expect(201);
    const two = PaymentMethods.parse((await http().post(pay('/bank-accounts')).set('authorization', owner.auth).send(bank('9876543210')).expect(201)).body);
    const [first, second] = two.map((m) => m.id);
    expect(errorCode((await http().post(pay('/bank-accounts')).set('authorization', owner.auth).send(bank()).expect(422)).body)).toBe('BANK_ACCOUNT_EXISTS');
    expect(errorCode((await http().delete(pay(`/${first}`)).set('authorization', owner.auth).expect(422)).body)).toBe('MAIN_ACCOUNT_REMOVAL');

    await http().post(pay(`/${second}/main`)).set('authorization', owner.auth).expect(200);
    await http().delete(pay(`/${first}`)).set('authorization', owner.auth).expect(200);
    const left = PaymentMethods.parse((await http().get(pay('')).set('authorization', operator.auth).expect(200)).body);
    expect(left).toEqual([expect.objectContaining({ id: second, kind: 'bank', isMain: true })]);

    await setStatus(orgId, 'live', new Date());
    expect(errorCode((await http().delete(pay(`/${second}`)).set('authorization', owner.auth).expect(422)).body)).toBe('LAST_PAYMENT_METHOD');
  });

  it('QRIS: a new image replaces the old one, which is deleted', async () => {
    const { owner, operator } = await team();
    const first = await upload(owner.auth, 'qris_code');
    await put('payment-methods/qris', owner.auth, { mediaId: first }).expect(200);
    const second = await upload(owner.auth, 'qris_code');
    const methods = PaymentMethods.parse((await put('payment-methods/qris', owner.auth, { mediaId: second }).expect(200)).body);
    expect(methods).toEqual([expect.objectContaining({ kind: 'qris', mediaId: second })]);
    expect(await prisma.mediaFile.count({ where: { id: first } })).toBe(0);
    await http().get(`/media/${second}`).set('authorization', operator.auth).expect(200);
  });

  it('the KTP: only the Owner, never opened by the team, and not after approval', async () => {
    const { orgId, owner, admin } = await team();
    const ktp = await upload(owner.auth, 'ktp');
    expect((await put('owner-id', admin.auth, { mediaId: ktp })).status).toBe(403);
    await put('owner-id', owner.auth, { mediaId: ktp }).expect(200);
    expect((await http().get('/provider/owner-id').set('authorization', owner.auth).expect(200)).body).toMatchObject({ uploaded: true });
    await http().get('/provider/owner-id').set('authorization', admin.auth).expect(403);
    await http().get(`/media/${ktp}`).set('authorization', admin.auth).expect(404);

    await setStatus(orgId, 'live', new Date());
    const late = await put('owner-id', owner.auth, { mediaId: await upload(owner.auth, 'ktp') }).expect(422);
    expect(errorCode(late.body)).toBe('OWNER_ID_LOCKED');
  });

  it('nothing changes while Sernus reviews it', async () => {
    const { orgId, owner } = await team();
    await setStatus(orgId, 'in_review');
    expect(errorCode((await put('profile/basics', owner.auth, basics()).expect(422)).body)).toBe('BUSINESS_LOCKED');
    expect(errorCode((await http().post('/provider/payment-methods/bank-accounts').set('authorization', owner.auth).send(bank()).expect(422)).body)).toBe('BUSINESS_LOCKED');
  });

  it('a save from an older copy saves nothing (version check)', async () => {
    const { orgId, owner } = await team();
    const repository = app.get<ProviderOrgRepository>(PROVIDER_ORG_REPOSITORY);
    const stale = (await repository.get(orgId))!;
    await put('profile/links', owner.auth, { website: { value: 'https://a.id', on: true } }).expect(200);
    stale.setLinks({ website: null, instagram: { value: 'stale', on: true }, facebook: null, googleMaps: null });
    expect(await repository.save(stale)).toBe(false);
    const profile = ProviderProfile.parse((await http().get('/provider/profile').set('authorization', owner.auth).expect(200)).body);
    expect(profile.links.website).toEqual({ value: 'https://a.id', on: true });
  });
});
