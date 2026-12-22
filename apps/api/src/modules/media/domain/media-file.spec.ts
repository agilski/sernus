import type { UserKind } from '@sernus/contracts';
import { describe, expect, it } from 'vitest';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';
import { MediaFile, sniffContentType } from './media-file.js';

const now = new Date('2026-12-10T10:00:00Z');
const later = new Date('2026-12-10T10:01:00Z');
const id = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const customer = { userId: '0193a1b2-0000-7000-8000-000000000001', kind: 'customer' as const };
const staff = { userId: '0193a1b2-0000-7000-8000-000000000002', kind: 'staff' as const };

const photo = (owner: { userId: string; kind: UserKind } = customer) => MediaFile.request({ id, owner, purpose: 'chat_photo', contentType: 'image/jpeg', size: 2_000, now });
const pdf = () => MediaFile.request({ id, owner: customer, purpose: 'payment_proof', contentType: 'application/pdf', size: 3_000, now });

describe('MediaFile.request', () => {
  it('starts pending, stored under its own id (never a client file name)', () => {
    const media = photo();
    expect(media.status).toBe('pending');
    expect(media.objectKey).toBe(`uploads/${id}`);
    expect(media.ownerId).toBe(customer.userId);
    expect(media.subject).toBeNull();
  });

  it.each([
    ['customer', 'ktp'],
    ['customer', 'provider_photo'],
    ['customer', 'qris_code'],
    ['customer', 'work_evidence'],
    ['staff', 'brief_file'],
    ['admin', 'chat_photo'],
    ['admin', 'ktp'],
  ] as const)('refuses a %s uploading a %s', (kind, purpose) => {
    const owner = { userId: customer.userId, kind };
    expect(() => MediaFile.request({ id, owner, purpose, contentType: 'image/png', size: 10, now })).toThrow(ForbiddenError);
  });

  it.each([
    ['customer', 'payment_proof'],
    ['customer', 'brief_file'],
    ['staff', 'ktp'],
    ['staff', 'work_evidence'],
    ['staff', 'qris_code'],
    ['staff', 'payment_proof'],
    ['customer', 'report_file'],
    ['staff', 'report_file'],
    ['admin', 'report_file'],
    ['admin', 'payment_proof'],
  ] as const)('lets a %s upload a %s', (kind, purpose) => {
    const owner = { userId: customer.userId, kind };
    expect(MediaFile.request({ id, owner, purpose, contentType: 'image/png', size: 10, now }).status).toBe('pending');
  });

  it('refuses a type the purpose does not take, and a size over 10 MB', () => {
    expect(() => MediaFile.request({ id, owner: staff, purpose: 'ktp', contentType: 'application/pdf', size: 10, now })).toThrow(RuleViolationError);
    expect(() => MediaFile.request({ id, owner: customer, purpose: 'chat_photo', contentType: 'image/png', size: 10 * 1024 * 1024 + 1, now })).toThrow(
      RuleViolationError,
    );
  });
});

describe('MediaFile.confirm', () => {
  it('sends a photo to processing and raises MediaUploaded', () => {
    const media = photo();
    expect(media.confirm({ size: 2_000, sniffedType: 'image/jpeg' }, later)).toBe('accepted');
    expect(media.status).toBe('processing');
    expect(media.pullEvents()).toEqual([
      { type: 'MediaUploaded', occurredAt: later, payload: { mediaId: id, purpose: 'chat_photo', ownerId: customer.userId, contentType: 'image/jpeg' } },
    ]);
  });

  it('makes a PDF ready straight away', () => {
    const media = pdf();
    expect(media.confirm({ size: 3_000, sniffedType: 'application/pdf' }, later)).toBe('accepted');
    expect(media.status).toBe('ready');
    // Kept files live under media/; uploads/ only holds files on their way in.
    expect(media.objectKey).toBe(`media/${id}/file.pdf`);
    expect(media.pullEvents().map((e) => e.type)).toEqual(['MediaUploaded']);
  });

  it.each([
    ['another size', { size: 2_001, sniffedType: 'image/jpeg' as const }],
    ['another type than announced', { size: 2_000, sniffedType: 'image/png' as const }],
    ['no known file signature', { size: 2_000, sniffedType: null }],
  ])('rejects a file with %s', (_, stored) => {
    const media = photo();
    expect(media.confirm(stored, later)).toBe('rejected');
    expect(media.status).toBe('rejected');
    expect(media.pullEvents()).toEqual([]);
  });

  it('does nothing when confirmed again', () => {
    const media = photo();
    media.confirm({ size: 2_000, sniffedType: 'image/jpeg' }, later);
    media.pullEvents();
    expect(media.confirm({ size: 2_000, sniffedType: 'image/jpeg' }, later)).toBe('accepted');
    expect(media.pullEvents()).toEqual([]);
  });

  it('stays rejected once rejected', () => {
    const media = photo();
    media.confirm({ size: 1, sniffedType: 'image/jpeg' }, later);
    expect(media.confirm({ size: 2_000, sniffedType: 'image/jpeg' }, later)).toBe('rejected');
  });
});

describe('MediaFile.processed', () => {
  it('becomes a ready WebP photo with a thumbnail', () => {
    const media = photo();
    media.confirm({ size: 2_000, sniffedType: 'image/jpeg' }, later);
    media.processed({ size: 900 }, later);
    expect(media.status).toBe('ready');
    expect(media.contentType).toBe('image/webp');
    expect(media.size).toBe(900);
    expect(media.objectKey).toBe(`media/${id}/full.webp`);
    expect(media.thumbnailKey).toBe(`media/${id}/thumb.webp`);
  });

  it('only follows processing', () => {
    expect(() => photo().processed({ size: 1 }, later)).toThrow(RuleViolationError);
  });
});

describe('MediaFile.attach', () => {
  const ready = () => {
    const media = photo(staff);
    media.confirm({ size: 2_000, sniffedType: 'image/jpeg' }, later);
    return media;
  };
  const subject = { type: 'chat_message', id: '0193a1b2-0000-7000-8000-0000000000aa' };

  it('attaches the uploader’s own file once, for an allowed purpose', () => {
    const media = ready();
    media.attach({ by: staff.userId, purposes: ['chat_photo'], subject });
    expect(media.subject).toEqual(subject);
    // The same subject again is a retry, not a second use.
    media.attach({ by: staff.userId, purposes: ['chat_photo'], subject });
  });

  it('refuses someone else’s file, another purpose, a second subject, or a rejected file', () => {
    expect(() => ready().attach({ by: customer.userId, purposes: ['chat_photo'], subject })).toThrow(ForbiddenError);
    expect(() => ready().attach({ by: staff.userId, purposes: ['work_evidence'], subject })).toThrow(RuleViolationError);
    const used = ready();
    used.attach({ by: staff.userId, purposes: ['chat_photo'], subject });
    expect(() => used.attach({ by: staff.userId, purposes: ['chat_photo'], subject: { ...subject, id: id } })).toThrow(RuleViolationError);
    expect(() => photo(staff).attach({ by: staff.userId, purposes: ['chat_photo'], subject })).toThrow(RuleViolationError);
  });

  it('with uploadedFrom, refuses a file whose upload began before then (8.3: a no-show photo taken after arriving)', () => {
    const code = (fn: () => void) => {
      try {
        fn();
      } catch (e) {
        return (e as RuleViolationError).code;
      }
      return 'no error';
    };
    expect(code(() => ready().attach({ by: staff.userId, purposes: ['chat_photo'], subject, uploadedFrom: new Date(now.getTime() + 1) }))).toBe('MEDIA_TOO_OLD');
    expect(code(() => ready().attach({ by: staff.userId, purposes: ['chat_photo'], subject, uploadedFrom: now }))).toBe('no error');
  });
});

describe('sniffContentType', () => {
  const bytes = (...values: number[]) => Uint8Array.from(values);
  const ascii = (text: string) => new TextEncoder().encode(text);

  it.each([
    ['image/jpeg', bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10)],
    ['image/png', bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)],
    ['image/webp', ascii('RIFF\x00\x00\x00\x00WEBPVP8 ')],
    ['application/pdf', ascii('%PDF-1.7\n')],
  ])('knows %s by its first bytes', (type, start) => {
    expect(sniffContentType(start)).toBe(type);
  });

  it.each([
    ['HTML', ascii('<!doctype html>')],
    ['SVG', ascii('<svg xmlns=')],
    ['a RIFF that is not WebP', ascii('RIFF\x00\x00\x00\x00WAVEfmt ')],
    ['nothing', bytes()],
  ])('knows nothing of %s', (_, start) => {
    expect(sniffContentType(start)).toBeNull();
  });
});
