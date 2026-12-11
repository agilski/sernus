import { Inject, Injectable } from '@nestjs/common';
import type { MediaView } from '@sernus/contracts';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { SNIFF_BYTES, sniffContentType } from '../domain/media-file.js';
import { MediaViews } from './media-views.js';
import { MEDIA_REPOSITORY, type MediaRepository } from './ports/media.repository.js';
import { STORAGE, type StoragePort } from './ports/storage.port.js';

/**
 * Step 3 of an upload. Checks the stored file is exactly the one announced (size, and its first
 * bytes match the type), then hands a photo to the worker (MediaUploaded) or moves a PDF to
 * `media/<id>/file.pdf` and makes it ready.
 * A file that isn't what was announced is deleted.
 */
@Injectable()
export class ConfirmUploadUseCase {
  constructor(
    @Inject(MEDIA_REPOSITORY) private readonly media: MediaRepository,
    @Inject(STORAGE) private readonly storage: StoragePort,
    private readonly views: MediaViews,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(user: AuthUser, mediaId: string): Promise<MediaView> {
    const media = await this.media.get(mediaId);
    if (!media || media.ownerId !== user.userId) throw new NotFoundError('No such file');
    if (media.status === 'rejected') throw rejected();
    if (media.status !== 'pending') return this.views.of(media, media.purpose !== 'ktp');

    const stored = await this.storage.head(media.objectKey);
    if (!stored) throw new RuleViolationError('UPLOAD_MISSING', 'The file has not reached the storage');
    const sniffedType = stored.size === media.size ? sniffContentType(await this.storage.readStart(media.objectKey, SNIFF_BYTES)) : null;

    const uploadKey = media.objectKey;
    const outcome = media.confirm({ size: stored.size, sniffedType }, this.clock.now());
    // A PDF is kept as it is, moved out of uploads/: copied before the row names it, the original
    // deleted after (a crash in between leaves keys the clean-up still finds, see storedKeysOf).
    const moved = outcome === 'accepted' && !media.isPhoto;
    if (moved) await this.storage.copy(uploadKey, media.objectKey, media.contentType);
    if (!(await this.media.save(media, { status: 'pending' }))) {
      // Another confirm got there first: answer with what it decided.
      return this.execute(user, mediaId);
    }
    if (outcome === 'rejected') {
      await this.storage.remove([uploadKey]);
      throw rejected();
    }
    if (moved) await this.storage.remove([uploadKey]);
    return this.views.of(media, media.purpose !== 'ktp');
  }
}

const rejected = () => new RuleViolationError('UPLOAD_REJECTED', 'The stored file is not the one announced');
