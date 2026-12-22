import { z } from 'zod';
import { Id, UtcTimestamp } from './common.js';

/**
 * What a file is for. It sets the allowed types, who may upload it and, until another module
 * attaches it to a booking, chat or provider, who may see it (only its uploader; a KTP only Sernus).
 * Refund and admin fee statement proofs are `payment_proof`; a no-show photo is `work_evidence`.
 */
export const MediaPurpose = z.enum([
  'ktp',
  'profile_photo',
  'provider_photo',
  'qris_code',
  'payment_proof',
  'work_evidence',
  'chat_photo',
  'brief_file',
  /** The one optional photo on a Book Now form (the customer's). */
  'booking_photo',
  /** Photos or screenshots on a report or a reply to Sernus (13.1): customers, staff and Sernus. */
  'report_file',
]);
export type MediaPurpose = z.infer<typeof MediaPurpose>;

/**
 * Upload types. HEIC is refused (the server can't clean it): the apps' image pickers send JPEG.
 * Every photo is re-encoded as WebP by the worker, so a ready photo is always `image/webp`.
 */
export const MediaContentType = z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
export type MediaContentType = z.infer<typeof MediaContentType>;

/** 10 MB for every purpose. */
export const MEDIA_MAX_BYTES = 10 * 1024 * 1024;

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const satisfies readonly MediaContentType[];
/** Purposes that also take a PDF (bank receipts, reference documents). */
const PDF_PURPOSES: ReadonlySet<MediaPurpose> = new Set(['payment_proof', 'brief_file']);

export const allowedContentTypes = (purpose: MediaPurpose): MediaContentType[] =>
  PDF_PURPOSES.has(purpose) ? [...PHOTO_TYPES, 'application/pdf'] : [...PHOTO_TYPES];

/** Step 1: ask for an upload. The size is exact: the storage refuses a file of any other size. */
export const CreateUploadRequest = z
  .object({
    purpose: MediaPurpose,
    contentType: MediaContentType,
    size: z.number().int().min(1).max(MEDIA_MAX_BYTES),
  })
  .refine((body) => allowedContentTypes(body.purpose).includes(body.contentType), {
    path: ['contentType'],
    message: 'This file type is not allowed for this purpose',
  });
export type CreateUploadRequest = z.infer<typeof CreateUploadRequest>;

/**
 * Step 2: the client POSTs a multipart form straight to `url` with every entry of `fields` (they
 * include the key, the policy and the Content-Type), then `file` last, before `expiresAt`. The
 * storage refuses any other size or type. Step 3: `POST /media/:id/confirm`.
 */
export const MediaUpload = z.object({
  mediaId: Id,
  url: z.url(),
  fields: z.record(z.string(), z.string()),
  expiresAt: UtcTimestamp,
});
export type MediaUpload = z.infer<typeof MediaUpload>;

/**
 * pending: waiting for the file · processing: the worker is cleaning a photo (metadata removed,
 * resized, thumbnail) · ready: can be seen · rejected: not the file that was announced, or unreadable.
 */
export const MediaStatus = z.enum(['pending', 'processing', 'ready', 'rejected']);
export type MediaStatus = z.infer<typeof MediaStatus>;

/** A file as its viewer sees it. URLs are short-lived (`urlExpiresAt`); fetch the view again after. */
export const MediaView = z.object({
  id: Id,
  purpose: MediaPurpose,
  status: MediaStatus,
  contentType: MediaContentType,
  size: z.number().int().nonnegative(),
  /** Null until ready, and always for a KTP outside Sernus admin. */
  url: z.url().nullable(),
  /** 400 px WebP for photos; null for PDFs. */
  thumbnailUrl: z.url().nullable(),
  urlExpiresAt: UtcTimestamp.nullable(),
  createdAt: UtcTimestamp,
});
export type MediaView = z.infer<typeof MediaView>;

/** `error.code` values from the media routes. */
export const MediaErrorCode = z.enum([
  /** This account kind can't upload files for this purpose. */
  'MEDIA_PURPOSE_NOT_ALLOWED',
  /** Confirm came before the file reached the storage (or after its upload URL expired). */
  'UPLOAD_MISSING',
  /** The stored file isn't the one announced (size or type); it was deleted. */
  'UPLOAD_REJECTED',
  /** The storage isn't configured on this server. */
  'STORAGE_UNAVAILABLE',
]);
export type MediaErrorCode = z.infer<typeof MediaErrorCode>;
