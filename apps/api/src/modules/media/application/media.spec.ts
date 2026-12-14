import type { AuthUser } from '../../../shared/application/auth-user.js';
import { ConflictError, ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { FakeClock, InMemoryAdminAuditLog } from '../../../../test/fakes/identity.fakes.js';
import { FakeImageCleaner, FakeStorage, InMemoryMedia, jpegBytes, pdfBytes } from '../../../../test/fakes/media.fakes.js';
import { CleanUpMediaUseCase } from './clean-up-media.use-case.js';
import { ConfirmUploadUseCase } from './confirm-upload.use-case.js';
import { GetMediaUseCase } from './get-media.use-case.js';
import { MediaAccessRules } from './media-access-rules.js';
import { MediaService } from './media.service.js';
import { MediaViews } from './media-views.js';
import { ProcessPhotoUseCase } from './process-photo.use-case.js';
import { RequestUploadUseCase } from './request-upload.use-case.js';

const T0 = new Date('2026-12-10T03:00:00.000Z');
const HOUR = 3_600_000;
const customer: AuthUser = { userId: '0193a1b2-0000-7000-8000-000000000001', kind: 'customer', sessionId: 's1' };
const otherCustomer: AuthUser = { userId: '0193a1b2-0000-7000-8000-000000000009', kind: 'customer', sessionId: 's9' };
const owner: AuthUser = { userId: '0193a1b2-0000-7000-8000-000000000002', kind: 'staff', sessionId: 's2' };
const admin: AuthUser = { userId: '0193a1b2-0000-7000-8000-000000000003', kind: 'admin', sessionId: 's3' };

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof RuleViolationError || error instanceof ForbiddenError) return error.code;
    if (error instanceof NotFoundError) return 'NOT_FOUND';
    if (error instanceof ConflictError) return 'CONFLICT';
    throw error;
  }
  throw new Error('expected an error');
};

const setup = () => {
  const media = new InMemoryMedia();
  const storage = new FakeStorage();
  const clock = new FakeClock(T0);
  const audit = new InMemoryAdminAuditLog();
  const rules = new MediaAccessRules();
  const views = new MediaViews(storage, clock);
  const request = new RequestUploadUseCase(media, storage, clock);
  const confirm = new ConfirmUploadUseCase(media, storage, views, clock);
  const process = new ProcessPhotoUseCase(media, storage, new FakeImageCleaner(), clock);
  const get = new GetMediaUseCase(media, views, rules, audit, clock);
  const service = new MediaService(media, storage, rules, views);
  const cleanUp = new CleanUpMediaUseCase(media, storage, clock);

  /** Asks, uploads `body` the way a client does, and confirms. */
  const upload = async (user: AuthUser, purpose: Parameters<typeof request.execute>[1]['purpose'], body: Uint8Array, contentType = 'image/jpeg' as const) => {
    const { mediaId } = await request.execute(user, { purpose, contentType, size: body.length });
    storage.put(`uploads/${mediaId}`, body, contentType);
    return confirm.execute(user, mediaId);
  };

  return { media, storage, clock, audit, rules, request, confirm, process, get, service, cleanUp, upload };
};

describe('Request an upload (roadmap 2.1)', () => {
  it('gives a 10-minute presigned form for uploads/<id> with the exact size and type', async () => {
    const { request, storage, media } = setup();
    const upload = await request.execute(customer, { purpose: 'chat_photo', contentType: 'image/png', size: 1234 });
    expect(upload.url).toBe('https://storage.test/bucket');
    expect(upload.expiresAt).toBe(new Date(T0.getTime() + 10 * 60_000).toISOString());
    expect(storage.uploads).toEqual([{ key: `uploads/${upload.mediaId}`, contentType: 'image/png', size: 1234, expiresInSeconds: 600 }]);
    expect((await media.get(upload.mediaId))?.status).toBe('pending');
  });

  it('refuses a purpose the account kind may not upload', async () => {
    const { request } = setup();
    expect(await codeOf(request.execute(customer, { purpose: 'ktp', contentType: 'image/png', size: 10 }))).toBe('MEDIA_PURPOSE_NOT_ALLOWED');
    expect(await codeOf(request.execute(admin, { purpose: 'chat_photo', contentType: 'image/png', size: 10 }))).toBe('MEDIA_PURPOSE_NOT_ALLOWED');
  });
});

describe('Confirm an upload', () => {
  it('sends a photo to the worker: processing, MediaUploaded in the outbox, no URL yet', async () => {
    const { upload, media } = setup();
    const view = await upload(customer, 'chat_photo', jpegBytes());
    expect(view).toMatchObject({ status: 'processing', url: null, thumbnailUrl: null, contentType: 'image/jpeg' });
    expect(media.events.map((e) => e.type)).toEqual(['MediaUploaded']);
  });

  it('makes a PDF ready with a 1-hour URL and no thumbnail, moved out of uploads/', async () => {
    const { upload, storage } = setup();
    const body = pdfBytes();
    const view = await upload(customer, 'payment_proof', body, 'application/pdf' as never);
    expect(view.status).toBe('ready');
    expect(view.url).toBe(`https://storage.test/bucket/media/${view.id}/file.pdf?expires=3600`);
    expect(storage.objects.get(`media/${view.id}/file.pdf`)).toEqual({ body, contentType: 'application/pdf' });
    expect(storage.objects.has(`uploads/${view.id}`)).toBe(false);
    expect(view.thumbnailUrl).toBeNull();
    expect(view.urlExpiresAt).toBe(new Date(T0.getTime() + HOUR).toISOString());
  });

  it('says UPLOAD_MISSING before the file arrives, and keeps it pending', async () => {
    const { request, confirm, media } = setup();
    const { mediaId } = await request.execute(customer, { purpose: 'chat_photo', contentType: 'image/jpeg', size: 2_000 });
    expect(await codeOf(confirm.execute(customer, mediaId))).toBe('UPLOAD_MISSING');
    expect((await media.get(mediaId))?.status).toBe('pending');
  });

  it('rejects and deletes a file that is not what was announced (an HTML page sent as a JPEG)', async () => {
    const { request, confirm, storage, media } = setup();
    const { mediaId } = await request.execute(customer, { purpose: 'chat_photo', contentType: 'image/jpeg', size: 15 });
    storage.put(`uploads/${mediaId}`, new TextEncoder().encode('<!doctype html>'), 'image/jpeg');
    expect(await codeOf(confirm.execute(customer, mediaId))).toBe('UPLOAD_REJECTED');
    expect((await media.get(mediaId))?.status).toBe('rejected');
    expect(storage.objects.has(`uploads/${mediaId}`)).toBe(false);
    expect(media.events).toEqual([]);
  });

  it('is not found for anyone but the uploader', async () => {
    const { request, confirm } = setup();
    const { mediaId } = await request.execute(customer, { purpose: 'chat_photo', contentType: 'image/jpeg', size: 2_000 });
    expect(await codeOf(confirm.execute(otherCustomer, mediaId))).toBe('NOT_FOUND');
  });

  it('answers a repeated confirm with the same file, without a second event', async () => {
    const { upload, confirm, media } = setup();
    const first = await upload(customer, 'chat_photo', jpegBytes());
    expect((await confirm.execute(customer, first.id)).status).toBe('processing');
    expect(media.events).toHaveLength(1);
  });
});

describe('Process a photo (worker, on MediaUploaded)', () => {
  it('serves only the cleaned WebP and its thumbnail; the original is deleted', async () => {
    const { upload, process, get, storage } = setup();
    const { id } = await upload(customer, 'chat_photo', jpegBytes());
    await process.execute(id);
    expect(storage.objects.has(`uploads/${id}`)).toBe(false);
    expect([...storage.objects.keys()].sort()).toEqual([`media/${id}/full.webp`, `media/${id}/thumb.webp`]);
    expect(await get.execute(customer, id)).toMatchObject({
      status: 'ready',
      contentType: 'image/webp',
      size: 'RIFF....WEBPfull'.length,
      url: `https://storage.test/bucket/media/${id}/full.webp?expires=3600`,
      thumbnailUrl: `https://storage.test/bucket/media/${id}/thumb.webp?expires=3600`,
    });
  });

  it('rejects a photo it cannot read and deletes it', async () => {
    const { request, confirm, process, storage, media } = setup();
    // A PNG signature with garbage after it: passes the confirm check, fails to decode.
    const fake = new Uint8Array(100);
    fake.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const { mediaId } = await request.execute(customer, { purpose: 'chat_photo', contentType: 'image/png', size: 100 });
    storage.put(`uploads/${mediaId}`, fake);
    await confirm.execute(customer, mediaId);
    await process.execute(mediaId);
    expect((await media.get(mediaId))?.status).toBe('rejected');
    expect(storage.objects.size).toBe(0);
  });

  it('does nothing for a file that is not processing (the event delivered twice)', async () => {
    const { upload, process, storage } = setup();
    const { id } = await upload(customer, 'chat_photo', jpegBytes());
    await process.execute(id);
    await process.execute(id);
    await process.execute('0193a1b2-0000-7000-8000-00000000dead');
    expect(storage.objects.size).toBe(2);
  });
});

describe('See a file', () => {
  it('is not found for others until a module attaches it and its rule lets them see it', async () => {
    const { upload, process, get, service, rules } = setup();
    const { id } = await upload(owner, 'chat_photo', jpegBytes());
    await process.execute(id);
    expect(await codeOf(get.execute(customer, id))).toBe('NOT_FOUND');

    const thread = '0193a1b2-0000-7000-8000-0000000000aa';
    rules.allow('chat_thread', async (viewer, subjectId) => subjectId === thread && viewer.userId === customer.userId);
    await service.attach(id, { by: owner.userId, purposes: ['chat_photo'], subject: { type: 'chat_thread', id: thread } });
    expect((await get.execute(customer, id)).url).not.toBeNull();
    expect(await codeOf(get.execute(otherCustomer, id))).toBe('NOT_FOUND');
    // Sernus admin sees other files only through a rule too (a report, later).
    expect(await codeOf(get.execute(admin, id))).toBe('NOT_FOUND');
  });

  it('shows a KTP only to Sernus admin, and records that it was seen', async () => {
    const { upload, process, get, audit } = setup();
    const { id } = await upload(owner, 'ktp', jpegBytes());
    await process.execute(id);

    const own = await get.execute(owner, id);
    expect(own).toMatchObject({ status: 'ready', url: null, thumbnailUrl: null, urlExpiresAt: null });
    expect(audit.entries).toEqual([]);

    expect((await get.execute(admin, id)).url).toContain(`media/${id}/full.webp`);
    expect(audit.entries).toEqual([{ adminId: admin.userId, action: 'media.ktp_viewed', targetType: 'media', targetId: id, at: T0 }]);

    expect(await codeOf(get.execute(customer, id))).toBe('NOT_FOUND');
  });
});

describe('MediaService (for other modules)', () => {
  it('removes a file and its stored objects', async () => {
    const { upload, process, service, storage, media } = setup();
    const { id } = await upload(owner, 'ktp', jpegBytes());
    await process.execute(id);
    await service.remove(id);
    expect(await media.get(id)).toBeNull();
    expect(storage.objects.size).toBe(0);
  });

  it('a PDF copied but not saved (a crash) is still found and deleted by the clean-up', async () => {
    const { request, storage, cleanUp, clock } = setup();
    const { mediaId } = await request.execute(customer, { purpose: 'payment_proof', contentType: 'application/pdf', size: pdfBytes().length });
    storage.put(`uploads/${mediaId}`, pdfBytes(), 'application/pdf');
    storage.put(`media/${mediaId}/file.pdf`, pdfBytes(), 'application/pdf');
    clock.advanceMinutes(61);
    expect(await cleanUp.execute()).toBe(1);
    expect(storage.objects.size).toBe(0);
  });

  it('refuses the second of two attaches racing to different subjects', async () => {
    const { upload, service, media } = setup();
    const { id } = await upload(customer, 'payment_proof', pdfBytes(), 'application/pdf' as never);
    const get = media.get.bind(media);
    // Both attaches read the file before either saves.
    const reads = [await get(id), await get(id)];
    media.get = async () => reads.shift() ?? null;
    await service.attach(id, { by: customer.userId, purposes: ['payment_proof'], subject: { type: 'payment', id: '0193a1b2-0000-7000-8000-0000000000b1' } });
    expect(await codeOf(service.attach(id, { by: customer.userId, purposes: ['payment_proof'], subject: { type: 'payment', id: '0193a1b2-0000-7000-8000-0000000000b2' } }))).toBe('CONFLICT');
    expect((await get(id))?.subject?.id).toBe('0193a1b2-0000-7000-8000-0000000000b1');
  });

  it('refuses a rule registered twice for one subject type', () => {
    const { rules } = setup();
    rules.allow('booking', async () => true);
    expect(() => rules.allow('booking', async () => true)).toThrow();
  });
});

describe('Clean up (worker, hourly)', () => {
  it('deletes uploads never confirmed after 1 hour and files never used after 7 days', async () => {
    const { request, upload, process, service, cleanUp, clock, media, storage } = setup();
    const abandoned = await request.execute(customer, { purpose: 'chat_photo', contentType: 'image/jpeg', size: 2_000 });
    storage.put(`uploads/${abandoned.mediaId}`, jpegBytes());
    const unused = await upload(customer, 'chat_photo', jpegBytes());
    await process.execute(unused.id);
    const used = await upload(customer, 'chat_photo', jpegBytes());
    await process.execute(used.id);
    await service.attach(used.id, { by: customer.userId, purposes: ['chat_photo'], subject: { type: 'chat_thread', id: used.id } });

    clock.set(new Date(T0.getTime() + HOUR + 1));
    expect(await cleanUp.execute()).toBe(1);
    expect(await media.get(abandoned.mediaId)).toBeNull();
    expect(storage.objects.has(`uploads/${abandoned.mediaId}`)).toBe(false);

    clock.set(new Date(T0.getTime() + 7 * 24 * HOUR + 1));
    expect(await cleanUp.execute()).toBe(1);
    expect(await media.get(unused.id)).toBeNull();
    expect(await media.get(used.id)).not.toBeNull();
    expect([...storage.objects.keys()].every((key) => key.includes(used.id))).toBe(true);
  });

  it('keeps a file attached after the sweep found it', async () => {
    const { upload, process, service, cleanUp, clock, media } = setup();
    const { id } = await upload(customer, 'chat_photo', jpegBytes());
    await process.execute(id);
    clock.set(new Date(T0.getTime() + 7 * 24 * HOUR + 1));
    const findAbandoned = media.findAbandoned.bind(media);
    media.findAbandoned = async (input) => {
      const found = await findAbandoned(input);
      await service.attach(id, { by: customer.userId, purposes: ['chat_photo'], subject: { type: 'chat_thread', id } });
      return found;
    };
    expect(await cleanUp.execute()).toBe(0);
    expect(await media.get(id)).not.toBeNull();
  });
});

describe('Public photo links (roadmap 4.1)', () => {
  const org = { type: 'provider', id: '0193a1b2-0000-7000-8000-0000000000a1' };
  const otherOrg = { type: 'provider', id: '0193a1b2-0000-7000-8000-0000000000a2' };

  it('links ready photos of that subject and purpose only, for an hour', async () => {
    const { upload, process, service } = setup();
    const ready = (await upload(owner, 'provider_photo', jpegBytes())).id;
    await process.execute(ready);
    await service.attach(ready, { by: owner.userId, purposes: ['provider_photo'], subject: org });
    const processing = (await upload(owner, 'provider_photo', jpegBytes())).id;
    await service.attach(processing, { by: owner.userId, purposes: ['provider_photo'], subject: org });
    const elsewhere = (await upload(owner, 'provider_photo', jpegBytes())).id;
    await process.execute(elsewhere);
    await service.attach(elsewhere, { by: owner.userId, purposes: ['provider_photo'], subject: otherOrg });
    const qris = (await upload(owner, 'qris_code', jpegBytes())).id;
    await process.execute(qris);
    await service.attach(qris, { by: owner.userId, purposes: ['qris_code'], subject: org });

    const { photos, expiresAt } = await service.publicPhotos(org, [ready, processing, elsewhere, qris, '0193a1b2-0000-7000-8000-00000000dead'], ['provider_photo']);
    expect([...photos.keys()]).toEqual([ready]);
    expect(photos.get(ready)).toEqual({
      id: ready,
      url: `https://storage.test/bucket/media/${ready}/full.webp?expires=3600`,
      thumbnailUrl: `https://storage.test/bucket/media/${ready}/thumb.webp?expires=3600`,
    });
    expect(expiresAt).toBe(new Date(T0.getTime() + HOUR).toISOString());
  });

  it('has no expiry when there is nothing to link', async () => {
    const { service } = setup();
    expect(await service.publicPhotos(org, [], ['provider_photo'])).toEqual({ photos: new Map(), expiresAt: null });
  });
});

describe('Attached photo links for a module that checked its reader (chat, roadmap 7.2)', () => {
  const subject = (id: string) => ({ type: 'chat_message', id });

  it('links each file attached to its own subject with that purpose; a processing one shows its status without a link', async () => {
    const { upload, process, service } = setup();
    const ready = (await upload(customer, 'chat_photo', jpegBytes())).id;
    await process.execute(ready);
    await service.attach(ready, { by: customer.userId, purposes: ['chat_photo'], subject: subject('m1') });
    const processing = (await upload(customer, 'chat_photo', jpegBytes())).id;
    await service.attach(processing, { by: customer.userId, purposes: ['chat_photo'], subject: subject('m2') });
    const otherMessage = (await upload(customer, 'chat_photo', jpegBytes())).id;
    await process.execute(otherMessage);
    await service.attach(otherMessage, { by: customer.userId, purposes: ['chat_photo'], subject: subject('m3') });

    const photos = await service.attachedPhotos(
      'chat_message',
      [
        { mediaId: ready, subjectId: 'm1' },
        { mediaId: processing, subjectId: 'm2' },
        { mediaId: otherMessage, subjectId: 'm1' },
        { mediaId: '0193a1b2-0000-7000-8000-00000000dead', subjectId: 'm1' },
      ],
      ['chat_photo'],
    );
    expect([...photos.keys()]).toEqual([ready, processing]);
    expect(photos.get(ready)).toEqual({
      id: ready,
      status: 'ready',
      url: `https://storage.test/bucket/media/${ready}/full.webp?expires=3600`,
      thumbnailUrl: `https://storage.test/bucket/media/${ready}/thumb.webp?expires=3600`,
      urlExpiresAt: new Date(T0.getTime() + HOUR).toISOString(),
    });
    expect(photos.get(processing)).toEqual({ id: processing, status: 'processing', url: null, thumbnailUrl: null, urlExpiresAt: null });
  });
});
