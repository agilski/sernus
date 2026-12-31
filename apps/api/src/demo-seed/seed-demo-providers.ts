import { randomBytes } from 'node:crypto';
import type { INestApplicationContext } from '@nestjs/common';
import { Area, AuthSession, Category, MediaUpload, type MediaPurpose, ProviderBusiness, SetupChecklist, SignUpResponse, VerifyPhoneResponse } from '@sernus/contracts';
import sharp from 'sharp';
import { z } from 'zod';
import { CreateAdminUseCase } from '../modules/identity/application/create-admin.use-case.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../modules/identity/application/ports/user-account.repository.js';
import { ApproveProviderUseCase } from '../modules/providers/application/review.use-case.js';
import { newId } from '../shared/domain/id.js';
import { OutboxHandlers } from '../shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../shared/infrastructure/prisma/prisma.service.js';
import { DEMO_PROVIDERS, type DemoProvider, type Rgb } from './demo-providers.js';
import type { DemoProviderKey, SeedInput } from './seed-input.js';

/** The two steps that need the server itself: Sernus's approval, and the worker's photo cleaning. */
export interface ServerSteps {
  approve(orgId: string): Promise<void>;
  processMedia(mediaId: string): Promise<void>;
}

export interface SeedOptions extends ServerSteps {
  /** The API to talk to (the seed's own in-process server). */
  baseUrl: string;
  owners: SeedInput;
  /** The WhatsApp code sent to a phone (staging: the fixed VERIFICATION_DEV_CODE). */
  codeFor(phone: string): string;
}

export interface SeedResult {
  key: DemoProviderKey;
  orgId: string;
  name: string | null;
  status: ProviderBusiness['status'];
  /** False when its Owner already existed: the seed left it as it was. */
  created: boolean;
}

/** The admin that approves the sample providers (in the admin log as "Demo seed"); nobody knows its password. */
export const SEED_ADMIN_EMAIL = 'demo-seed@example.com';

const ApiErrorBody = z.object({ code: z.string() }).partial();

/** A tiny client for the seed's own API. Errors name the route, status and error code, never the bodies (they hold logins). */
const client = (baseUrl: string) => {
  const send = async (method: string, path: string, opts: { auth?: string; body?: unknown }) => {
    const response = await fetch(new URL(path, baseUrl), {
      method,
      headers: {
        ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(opts.auth ? { authorization: `Bearer ${opts.auth}` } : {}),
        ...(method === 'POST' ? { 'idempotency-key': newId() } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    return { response, json: (await response.json().catch(() => null)) as unknown };
  };
  const failure = (method: string, path: string, status: number, json: unknown) =>
    new Error(`${method} ${path} failed: ${status} ${ApiErrorBody.safeParse(json).data?.code ?? ''}`.trim());

  /** Any 2xx, parsed with `schema` when given; anything else throws. */
  async function call<T = unknown>(method: string, path: string, opts: { auth?: string; body?: unknown; schema?: z.ZodType<T> } = {}): Promise<T> {
    const { response, json } = await send(method, path, opts);
    if (!response.ok) throw failure(method, path, response.status, json);
    return opts.schema ? opts.schema.parse(json) : (json as T);
  }

  /** The Owner's session, or null when no staff account has these logins yet. */
  async function logIn(login: { phone: string; password: string }): Promise<AuthSession | null> {
    const { response, json } = await send('POST', '/auth/staff/log-in', { body: login });
    if (response.status === 401) return null;
    if (!response.ok) throw failure('POST', '/auth/staff/log-in', response.status, json);
    return AuthSession.parse(json);
  }

  return { call, logIn };
};

/** A plain sample photo: the provider's colours, a few soft circles, no text (fonts differ per server). */
const samplePhoto = (palette: DemoProvider['palette'], width: number, height: number, seed: number) => {
  const hex = ({ r, g, b }: Rgb) => `rgb(${r},${g},${b})`;
  const circles = [0, 1, 2]
    .map((i) => {
      const cx = Math.round(width * (0.2 + 0.3 * i) + seed * 37) % width;
      const cy = Math.round(height * (0.3 + 0.2 * ((i + seed) % 3)));
      return `<circle cx="${cx}" cy="${cy}" r="${Math.round(Math.min(width, height) * (0.18 + 0.06 * i))}" fill="${hex(palette.accent)}" opacity="${0.35 + 0.15 * i}"/>`;
    })
    .join('');
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${circles}</svg>`);
  return sharp({ create: { width, height, channels: 3, background: palette.background } })
    .composite([{ input: svg }])
    .png()
    .toBuffer();
};

/**
 * Makes the sample providers through the same HTTP steps a real Owner takes (sign up, setup, submit),
 * then Sernus approves them. An Owner that can already log in is left alone, so a second run changes nothing.
 */
export async function seedDemoProviders(options: SeedOptions): Promise<SeedResult[]> {
  const { call, logIn } = client(options.baseUrl);
  const categories = await call('GET', '/categories', { schema: z.array(Category) });
  const areas = await call('GET', '/areas', { schema: z.array(Area) });
  const bekasi = areas.find((a) => a.slug === 'bekasi');
  if (!bekasi) throw new Error('The bekasi area is missing');

  const upload = async (auth: string, purpose: MediaPurpose, body: Buffer) => {
    const form = await call('POST', '/media/uploads', { auth, body: { purpose, contentType: 'image/png', size: body.length }, schema: MediaUpload });
    const data = new FormData();
    for (const [key, value] of Object.entries(form.fields)) data.append(key, value);
    data.append('file', new Blob([Uint8Array.from(body)]));
    const stored = await fetch(form.url, { method: 'POST', body: data });
    if (!stored.ok) throw new Error(`Storage refused the ${purpose} upload: ${stored.status}`);
    await call('POST', `/media/${form.mediaId}/confirm`, { auth });
    await options.processMedia(form.mediaId);
    return form.mediaId;
  };

  const results: SeedResult[] = [];
  for (const provider of DEMO_PROVIDERS) {
    const login = options.owners[provider.key];
    const existing = await logIn(login);
    if (existing) {
      const business = await call('GET', '/provider/business', { auth: existing.accessToken, schema: ProviderBusiness });
      results.push({ key: provider.key, orgId: business.id, name: business.name, status: business.status, created: false });
      continue;
    }

    const category = categories.find((c) => c.slug === provider.category);
    if (!category) throw new Error(`The ${provider.category} category is missing`);

    // The Owner signs up and verifies the phone.
    const email = `demo.owner.${provider.key}.${randomBytes(4).toString('hex')}@example.com`;
    const { verificationToken } = await call('POST', '/auth/staff/sign-up', { body: { name: provider.ownerName, email, acceptTerms: true, ...login }, schema: SignUpResponse });
    const session = await call('POST', '/auth/phone-verification/verify', { body: { verificationToken, code: options.codeFor(login.phone) }, schema: VerifyPhoneResponse });
    const auth = session.accessToken;

    // Setup: the required steps, photos and services, then Submit for review.
    const { id: orgId } = await call('POST', '/provider/business', { auth, schema: ProviderBusiness });
    await call('PUT', '/provider/profile/basics', {
      auth,
      body: { name: provider.name, details: provider.details, yearsExperience: provider.yearsExperience, categoryId: category.id, specialties: provider.specialties },
    });
    await call('PUT', '/provider/profile/location', { auth, body: { address: provider.address, lat: provider.lat, lng: provider.lng, areaIds: [bekasi.id] } });
    await call('PUT', '/provider/profile/working-hours', {
      auth,
      body: { days: provider.openDays.map((weekday) => ({ weekday, opens: provider.opens, closes: provider.closes })) },
    });
    const profileMediaId = await upload(auth, 'provider_photo', await samplePhoto(provider.palette, 600, 600, 0));
    const galleryMediaIds: string[] = [];
    for (const n of [1, 2, 3]) galleryMediaIds.push(await upload(auth, 'provider_photo', await samplePhoto(provider.palette, 1200, 800, n)));
    await call('PUT', '/provider/profile/photos', { auth, body: { profileMediaId, galleryMediaIds } });
    await call('POST', '/provider/payment-methods/bank-accounts', { auth, body: { ...provider.bank, accountHolder: provider.ownerName } });
    await call('PUT', '/provider/payment-methods/qris', { auth, body: { mediaId: await upload(auth, 'qris_code', await samplePhoto(provider.palette, 600, 600, 7)) } });
    await call('PUT', '/provider/owner-id', { auth, body: { mediaId: await upload(auth, 'ktp', await samplePhoto(provider.palette, 856, 540, 9)) } });
    for (const service of provider.services) await call('POST', '/provider/services', { auth, body: service });
    const checklist = await call('POST', '/provider/setup/submit', { auth, schema: SetupChecklist });
    if (checklist.requiredLeft !== 0) throw new Error(`${provider.key}: ${checklist.requiredLeft} required setup steps left`);

    // Sernus approves; the business goes live.
    await options.approve(orgId);
    const business = await call('GET', '/provider/business', { auth, schema: ProviderBusiness });
    results.push({ key: provider.key, orgId, name: business.name, status: business.status, created: true });
  }
  return results;
}

/**
 * The server steps run inside this process: approval as the "Demo seed" admin (made once, with a random
 * password nobody keeps), and the photo cleaning the worker would do (idempotent, so the worker doing it too is fine).
 */
export function inProcessSteps(app: INestApplicationContext): ServerSteps {
  // Outbox ids are UUIDv7: this run's events sort after this one (payloads aren't indexed).
  const since = newId();
  return {
    async processMedia(mediaId) {
      const handle = app.get(OutboxHandlers, { strict: false }).get('MediaUploaded', 'media.process-photo');
      if (!handle) throw new Error('No media.process-photo handler');
      const rows = await app.get(PrismaService, { strict: false }).outboxEvent.findMany({
        where: { id: { gte: since }, type: 'MediaUploaded', payload: { path: ['mediaId'], equals: mediaId } },
      });
      for (const row of rows) await handle({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() });
    },
    async approve(orgId) {
      const accounts = app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY, { strict: false });
      const adminId =
        (await accounts.findByConfirmedEmail('admin', SEED_ADMIN_EMAIL))?.id ??
        (await app.get(CreateAdminUseCase, { strict: false }).execute({ email: SEED_ADMIN_EMAIL, name: 'Demo seed', password: randomBytes(32).toString('base64url') })).adminId;
      await app.get(ApproveProviderUseCase, { strict: false }).execute({ userId: adminId }, orgId);
    },
  };
}
