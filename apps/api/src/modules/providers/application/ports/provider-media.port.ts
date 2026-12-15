import type { MediaPurpose, PublicPhoto } from '@sernus/contracts';

/** Files the business uses (photos, QRIS, KTP), through the media module's exported service. */
export interface ProviderMedia {
  /** Ties an uploaded file to the business; only its uploader can, and only for these purposes. */
  attach(mediaId: string, input: { by: string; orgId: string; purposes: readonly MediaPurpose[] }): Promise<void>;
  /** Deletes files the business no longer uses (a replaced photo, QRIS or KTP). */
  remove(mediaIds: readonly string[]): Promise<void>;
  /** Deletes one file now and throws if it can't (a file already gone is fine): for deletions that must happen, like the KTP. */
  deleteNow(mediaId: string): Promise<void>;
  /** Links anyone may open to the business's ready photos among these ids (never its QRIS or KTP). */
  publicPhotos(orgId: string, mediaIds: readonly string[]): Promise<{ photos: Map<string, PublicPhoto>; expiresAt: string | null }>;
  /** A link to the business's ready QRIS image, for a customer paying it (billing checks who); null if it can't be opened. */
  qrisLink(orgId: string, mediaId: string): Promise<{ url: string; urlExpiresAt: string | null } | null>;
}

export const PROVIDER_MEDIA = Symbol('ProviderMedia');

/** The media subject type for files attached to a business. */
export const PROVIDER_MEDIA_SUBJECT = 'provider';
