import { Inject, Injectable } from '@nestjs/common';
import type { MediaPurpose } from '@sernus/contracts';
import { ConflictError, NotFoundError } from '../../../shared/domain/errors.js';
import type { MediaSubject } from '../domain/media-file.js';
import { MediaAccessRules } from './media-access-rules.js';
import { storedKeysOf } from './media-views.js';
import { MEDIA_REPOSITORY, type MediaRepository } from './ports/media.repository.js';
import { STORAGE, type StoragePort } from './ports/storage.port.js';

/**
 * What other modules use (exported by MediaModule). A module that takes a media id from a client
 * (a payment proof, a chat photo) attaches it to its subject for the user who sent it, which also
 * checks the purpose; it registers who may see its subjects' files on `rules`.
 */
@Injectable()
export class MediaService {
  constructor(
    @Inject(MEDIA_REPOSITORY) private readonly media: MediaRepository,
    @Inject(STORAGE) private readonly storage: StoragePort,
    readonly rules: MediaAccessRules,
  ) {}

  async attach(mediaId: string, input: { by: string; purposes: readonly MediaPurpose[]; subject: MediaSubject }): Promise<void> {
    const media = await this.media.get(mediaId);
    if (!media) throw new NotFoundError('No such file');
    const expected = { status: media.status, subjectId: media.subject?.id ?? null };
    media.attach(input);
    if (!(await this.media.save(media, expected))) throw new ConflictError('The file changed while it was being attached');
  }

  /** Deletes a file and everything stored for it (a KTP 30 days after approval, a replaced photo). */
  async remove(mediaId: string): Promise<void> {
    const media = await this.media.get(mediaId);
    if (!media) return;
    await this.storage.remove(storedKeysOf(media));
    await this.media.remove(media.id);
  }
}
