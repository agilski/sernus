import { Inject, Injectable } from '@nestjs/common';
import type { MediaView } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { mediaKeys, type MediaFile } from '../domain/media-file.js';
import { STORAGE, type StoragePort } from './ports/storage.port.js';

/** Download URLs last an hour: long enough for a screen of photos, short enough to stop a shared link. */
export const DOWNLOAD_TTL_SECONDS = 60 * 60;

/** Builds what a viewer gets; URLs only for a ready file the viewer may open. */
@Injectable()
export class MediaViews {
  constructor(
    @Inject(STORAGE) private readonly storage: StoragePort,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async of(media: MediaFile, withUrls: boolean): Promise<MediaView> {
    const open = withUrls && media.status === 'ready';
    return {
      id: media.id,
      purpose: media.purpose,
      status: media.status,
      contentType: media.contentType,
      size: media.size,
      url: open ? await this.storage.presignDownload(media.objectKey, DOWNLOAD_TTL_SECONDS) : null,
      thumbnailUrl: open && media.thumbnailKey ? await this.storage.presignDownload(media.thumbnailKey, DOWNLOAD_TTL_SECONDS) : null,
      urlExpiresAt: open ? new Date(this.clock.now().getTime() + DOWNLOAD_TTL_SECONDS * 1000).toISOString() : null,
      createdAt: media.createdAt.toISOString(),
    };
  }
}

/** Every object a file may have left in storage (the original until processed, then the WebP pair). */
/**
 * Every key the file may have in the bucket, whatever step it reached: a crash between copying and
 * saving can leave bytes at a key the row doesn't name yet.
 */
export const storedKeysOf = (media: MediaFile): string[] => {
  const keys = mediaKeys(media.id);
  return [...new Set([keys.upload, keys.photo, keys.thumbnail, keys.pdf, media.objectKey, media.thumbnailKey].filter((key): key is string => key !== null))];
};
