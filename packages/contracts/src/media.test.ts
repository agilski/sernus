import { describe, expect, it } from 'vitest';
import { CreateUploadRequest, MEDIA_MAX_BYTES, MediaUpload, MediaView, allowedContentTypes } from './media.js';

const id = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('CreateUploadRequest', () => {
  it('takes a photo for any purpose', () => {
    expect(CreateUploadRequest.parse({ purpose: 'chat_photo', contentType: 'image/jpeg', size: 1_200_000 })).toEqual({
      purpose: 'chat_photo',
      contentType: 'image/jpeg',
      size: 1_200_000,
    });
  });

  it('takes a PDF only for payment proof and brief files', () => {
    expect(CreateUploadRequest.safeParse({ purpose: 'payment_proof', contentType: 'application/pdf', size: 500 }).success).toBe(true);
    expect(CreateUploadRequest.safeParse({ purpose: 'brief_file', contentType: 'application/pdf', size: 500 }).success).toBe(true);
    const ktp = CreateUploadRequest.safeParse({ purpose: 'ktp', contentType: 'application/pdf', size: 500 });
    expect(ktp.success).toBe(false);
    expect(ktp.error?.issues[0]?.path).toEqual(['contentType']);
  });

  it.each(['image/heic', 'image/gif', 'image/svg+xml', 'text/html'])('refuses %s', (contentType) => {
    expect(CreateUploadRequest.safeParse({ purpose: 'chat_photo', contentType, size: 500 }).success).toBe(false);
  });

  it('refuses empty files and files over 10 MB', () => {
    expect(CreateUploadRequest.safeParse({ purpose: 'chat_photo', contentType: 'image/png', size: 0 }).success).toBe(false);
    expect(CreateUploadRequest.safeParse({ purpose: 'chat_photo', contentType: 'image/png', size: MEDIA_MAX_BYTES }).success).toBe(true);
    expect(CreateUploadRequest.safeParse({ purpose: 'chat_photo', contentType: 'image/png', size: MEDIA_MAX_BYTES + 1 }).success).toBe(false);
  });

  it('lists the allowed types per purpose', () => {
    expect(allowedContentTypes('ktp')).toEqual(['image/jpeg', 'image/png', 'image/webp']);
    expect(allowedContentTypes('brief_file')).toContain('application/pdf');
  });
});

describe('MediaUpload and MediaView', () => {
  it('carries the presigned form the client posts the file with', () => {
    const upload = { mediaId: id, url: 'https://t3.storageapi.dev/bucket', fields: { key: `uploads/${id}`, Policy: 'x' }, expiresAt: '2026-12-10T10:00:00.000Z' };
    expect(MediaUpload.parse(upload)).toEqual(upload);
  });

  it('has no URL while the file is not ready to be seen', () => {
    const view = {
      id,
      purpose: 'ktp',
      status: 'ready',
      contentType: 'image/webp',
      size: 80_000,
      url: null,
      thumbnailUrl: null,
      urlExpiresAt: null,
      createdAt: '2026-12-10T10:00:00.000Z',
    };
    expect(MediaView.parse(view)).toEqual(view);
  });
});
