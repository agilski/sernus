import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { IMAGE_CLEANER, UnreadableImageError, type ImageCleaner } from './ports/image-cleaner.port.js';
import { MEDIA_REPOSITORY, type MediaRepository } from './ports/media.repository.js';
import { STORAGE, type StoragePort } from './ports/storage.port.js';

/**
 * Worker, on MediaUploaded for a photo: stores the cleaned WebP and thumbnail, then deletes the
 * original, which still has its metadata (GPS). Safe to run twice: only a processing file is touched.
 */
@Injectable()
export class ProcessPhotoUseCase {
  constructor(
    @Inject(MEDIA_REPOSITORY) private readonly media: MediaRepository,
    @Inject(STORAGE) private readonly storage: StoragePort,
    @Inject(IMAGE_CLEANER) private readonly cleaner: ImageCleaner,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(mediaId: string): Promise<void> {
    const media = await this.media.get(mediaId);
    if (!media || media.status !== 'processing') return;
    const original = media.objectKey;

    let cleaned: { full: Uint8Array; thumb: Uint8Array };
    try {
      cleaned = await this.cleaner.clean(await this.storage.read(original));
    } catch (error) {
      if (!(error instanceof UnreadableImageError)) throw error; // storage trouble: the job retries
      media.reject();
      if (await this.media.save(media, { status: 'processing' })) await this.storage.remove([original]);
      return;
    }

    media.processed({ size: cleaned.full.length }, this.clock.now());
    await this.storage.write(media.objectKey, cleaned.full, 'image/webp');
    await this.storage.write(media.thumbnailKey!, cleaned.thumb, 'image/webp');
    if (await this.media.save(media, { status: 'processing' })) await this.storage.remove([original]);
  }
}
