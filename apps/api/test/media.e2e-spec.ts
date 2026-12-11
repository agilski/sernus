import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, AuthSession, MediaUpload, MediaView, type MediaContentType, type MediaPurpose } from '@sernus/contracts';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { CreateAdminUseCase } from '../src/modules/identity/application/create-admin.use-case.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { CleanUpMediaUseCase } from '../src/modules/media/application/clean-up-media.use-case.js';
import { STORAGE, type StoragePort } from '../src/modules/media/application/ports/storage.port.js';
import type { S3Storage } from '../src/modules/media/infrastructure/s3-storage.js';
import { newId } from '../src/shared/domain/id.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated), Redis and the MinIO from `pnpm infra:up`, with S3_* in apps/api/.env.

const errorCode = (body: unknown) => ApiError.parse(body).error.code;

/** A phone photo: JPEG with GPS, camera and owner fields in its EXIF. */
const phonePhoto = () =>
  sharp({ create: { width: 1200, height: 900, channels: 3, background: { r: 102, g: 103, b: 170 } } })
    .jpeg()
    .withExif({
      IFD0: { Make: 'PhoneMaker', Copyright: 'Siti Rahma' },
      IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '6/1 14/1 18/1', GPSLongitudeRef: 'E', GPSLongitude: '106/1 59/1 0/1' },
    })
    .toBuffer();
const pdf = () => Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

describe('Media (e2e, roadmap 2.1)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let storage: StoragePort;
  const http = () => request(app.getHttpServer());

  const account = async (kind: 'customer' | 'staff') => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62813${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };
  const sernusAdmin = async () => {
    const email = `media.admin.${Date.now()}.${Math.floor(Math.random() * 1e6)}@sernus.id`;
    const { adminId } = await app.get(CreateAdminUseCase).execute({ email, name: 'Zahid', password: 'a-long-admin-pass' });
    const session = AuthSession.parse((await http().post('/auth/admin/log-in').send({ email, password: 'a-long-admin-pass' })).body);
    return { userId: adminId, auth: `Bearer ${session.accessToken}` };
  };

  const askUpload = (auth: string, purpose: MediaPurpose, contentType: MediaContentType, size: number) =>
    http().post('/media/uploads').set('authorization', auth).send({ purpose, contentType, size });

  /** What a client does with the presigned form: the fields, then the file, straight to the bucket. */
  const postToBucket = async (upload: MediaUpload, body: Uint8Array) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(upload.fields)) form.append(key, value);
    form.append('file', new Blob([Uint8Array.from(body)]));
    return fetch(upload.url, { method: 'POST', body: form });
  };

  /** Asks, uploads and confirms; returns the confirm response after checking its status. */
  const uploadFile = async (auth: string, purpose: MediaPurpose, contentType: MediaContentType, body: Uint8Array, status = 200) => {
    const upload = MediaUpload.parse((await askUpload(auth, purpose, contentType, body.length).expect(201)).body);
    expect((await postToBucket(upload, body)).ok).toBe(true);
    return http().post(`/media/${upload.mediaId}/confirm`).set('authorization', auth).expect(status);
  };

  /** Runs `media.process-photo` for this file's MediaUploaded event (what the worker does). */
  const runWorker = async (mediaId: string) => {
    const handler = app.get(OutboxHandlers).get('MediaUploaded', 'media.process-photo')!;
    const rows = await prisma.outboxEvent.findMany({ where: { type: 'MediaUploaded' } });
    for (const row of rows.filter((r) => (r.payload as { mediaId: string }).mediaId === mediaId)) {
      await handler({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() });
    }
  };

  const view = (auth: string, mediaId: string) => http().get(`/media/${mediaId}`).set('authorization', auth);
  const download = async (url: string) => new Uint8Array(await (await fetch(url)).arrayBuffer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    storage = app.get(STORAGE);
  });

  afterAll(async () => {
    await app.close();
  });

  it('uploads a photo straight to the bucket and serves only a cleaned copy with no location in it', async () => {
    const siti = await account('customer');
    const original = await phonePhoto();
    const confirmed = MediaView.parse((await uploadFile(siti.auth, 'chat_photo', 'image/jpeg', original)).body);
    expect(confirmed).toMatchObject({ status: 'processing', url: null });

    await runWorker(confirmed.id);
    const ready = MediaView.parse((await view(siti.auth, confirmed.id).expect(200)).body);
    expect(ready).toMatchObject({ status: 'ready', contentType: 'image/webp' });

    const full = await download(ready.url!);
    const meta = await sharp(full).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 1200, height: 900 });
    expect(meta.exif).toBeUndefined();
    expect(Buffer.from(full).toString('latin1')).not.toContain('Siti Rahma');
    expect((await sharp(await download(ready.thumbnailUrl!)).metadata()).width).toBe(400);
    // The original, with its GPS, is gone from the bucket.
    expect(await storage.head(`uploads/${confirmed.id}`)).toBeNull();
  });

  it('the bucket expires anything left in uploads/ after 7 days (a safety net for the hourly clean-up)', async () => {
    expect(await (storage as S3Storage).lifecycleRules()).toEqual([{ id: 'expire-uploads', prefix: 'uploads/', days: 7 }]);
  });

  it('takes a PDF receipt as payment proof and serves it as it is', async () => {
    const siti = await account('customer');
    const body = pdf();
    const ready = MediaView.parse((await uploadFile(siti.auth, 'payment_proof', 'application/pdf', body)).body);
    expect(ready.status).toBe('ready');
    const res = await fetch(ready.url!);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array(body));
    // Kept under media/; uploads/ only holds files on their way in.
    expect(new URL(ready.url!).pathname).toContain(`/media/${ready.id}/file.pdf`);
    expect(await storage.head(`uploads/${ready.id}`)).toBeNull();
  });

  it('the bucket itself refuses a file of another size than announced', async () => {
    const siti = await account('customer');
    const body = await phonePhoto();
    const upload = MediaUpload.parse((await askUpload(siti.auth, 'chat_photo', 'image/jpeg', body.length - 1).expect(201)).body);
    expect((await postToBucket(upload, body)).ok).toBe(false);
    expect(await storage.head(`uploads/${upload.mediaId}`)).toBeNull();
  });

  it('the bucket refuses a form whose Content-Type was changed', async () => {
    const siti = await account('customer');
    const body = await phonePhoto();
    const upload = MediaUpload.parse((await askUpload(siti.auth, 'chat_photo', 'image/jpeg', body.length).expect(201)).body);
    const res = await postToBucket({ ...upload, fields: { ...upload.fields, 'Content-Type': 'text/html' } }, body);
    expect(res.ok).toBe(false);
  });

  it('says UPLOAD_MISSING before the file arrives', async () => {
    const siti = await account('customer');
    const upload = MediaUpload.parse((await askUpload(siti.auth, 'chat_photo', 'image/png', 100).expect(201)).body);
    const res = await http().post(`/media/${upload.mediaId}/confirm`).set('authorization', siti.auth).expect(422);
    expect(errorCode(res.body)).toBe('UPLOAD_MISSING');
  });

  it('rejects and deletes a web page announced as a JPEG', async () => {
    const siti = await account('customer');
    const page = new TextEncoder().encode('<!doctype html><script>alert(document.cookie)</script>');
    const res = await uploadFile(siti.auth, 'chat_photo', 'image/jpeg', page, 422);
    expect(errorCode(res.body)).toBe('UPLOAD_REJECTED');
    const rows = await prisma.mediaFile.findMany({ where: { ownerId: siti.userId } });
    expect(rows.map((r) => r.status)).toEqual(['rejected']);
    expect(await storage.head(rows[0]!.objectKey)).toBeNull();
  });

  it('refuses types and purposes that are not allowed', async () => {
    const siti = await account('customer');
    expect((await askUpload(siti.auth, 'chat_photo', 'image/heic' as MediaContentType, 100)).status).toBe(400);
    expect((await askUpload(siti.auth, 'chat_photo', 'image/jpeg', 10 * 1024 * 1024 + 1)).status).toBe(400);
    expect(errorCode((await askUpload(siti.auth, 'ktp', 'image/jpeg', 100).expect(403)).body)).toBe('MEDIA_PURPOSE_NOT_ALLOWED');
    expect((await http().post('/media/uploads').send({ purpose: 'chat_photo', contentType: 'image/jpeg', size: 100 })).status).toBe(401);
  });

  it('another account gets 404 for a file, even its confirm', async () => {
    const siti = await account('customer');
    const budi = await account('customer');
    const ready = MediaView.parse((await uploadFile(siti.auth, 'payment_proof', 'application/pdf', pdf())).body);
    expect((await view(budi.auth, ready.id)).status).toBe(404);
    expect((await http().post(`/media/${ready.id}/confirm`).set('authorization', budi.auth)).status).toBe(404);
  });

  it('a KTP opens only for Sernus admin, and the admin log records it', async () => {
    const owner = await account('staff');
    const confirmed = MediaView.parse((await uploadFile(owner.auth, 'ktp', 'image/jpeg', await phonePhoto())).body);
    await runWorker(confirmed.id);

    expect(MediaView.parse((await view(owner.auth, confirmed.id).expect(200)).body)).toMatchObject({ status: 'ready', url: null });
    const admin = await sernusAdmin();
    const seen = MediaView.parse((await view(admin.auth, confirmed.id).expect(200)).body);
    expect((await sharp(await download(seen.url!)).metadata()).format).toBe('webp');
    const entries = await prisma.adminAuditEntry.findMany({ where: { adminId: admin.userId, action: 'media.ktp_viewed' } });
    expect(entries.map((e) => e.targetId)).toEqual([confirmed.id]);
  });

  it('the hourly clean-up deletes an upload never confirmed, row and object', async () => {
    const siti = await account('customer');
    const body = pdf();
    const upload = MediaUpload.parse((await askUpload(siti.auth, 'payment_proof', 'application/pdf', body.length).expect(201)).body);
    await postToBucket(upload, body);
    await prisma.mediaFile.update({ where: { id: upload.mediaId }, data: { createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) } });

    await app.get(CleanUpMediaUseCase).execute();
    expect(await prisma.mediaFile.findUnique({ where: { id: upload.mediaId } })).toBeNull();
    expect(await storage.head(`uploads/${upload.mediaId}`)).toBeNull();
  });
});
