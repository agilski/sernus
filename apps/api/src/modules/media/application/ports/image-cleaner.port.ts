/**
 * Cleans an uploaded photo: turned upright, every metadata field removed (GPS, device, time),
 * resized to fit 2048 px, re-encoded as WebP, plus a 400 px thumbnail.
 */
export interface ImageCleaner {
  /** Throws `UnreadableImageError` when the bytes aren't an image it can decode. */
  clean(original: Uint8Array): Promise<{ full: Uint8Array; thumb: Uint8Array }>;
}

export class UnreadableImageError extends Error {
  constructor(cause?: unknown) {
    super('The image could not be read', { cause });
    this.name = 'UnreadableImageError';
  }
}

export const IMAGE_CLEANER = Symbol('ImageCleaner');
