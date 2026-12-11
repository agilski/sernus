import { Inject, Injectable } from '@nestjs/common';
import type { CreateUploadRequest, MediaUpload } from '@sernus/contracts';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { newId } from '../../../shared/domain/id.js';
import { MediaFile } from '../domain/media-file.js';
import { MEDIA_REPOSITORY, type MediaRepository } from './ports/media.repository.js';
import { STORAGE, type StoragePort } from './ports/storage.port.js';

const UPLOAD_TTL_SECONDS = 10 * 60;

/** Step 1 of an upload: a pending file and a presigned form that accepts only that file. */
@Injectable()
export class RequestUploadUseCase {
  constructor(
    @Inject(MEDIA_REPOSITORY) private readonly media: MediaRepository,
    @Inject(STORAGE) private readonly storage: StoragePort,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(user: AuthUser, input: CreateUploadRequest): Promise<MediaUpload> {
    const now = this.clock.now();
    const media = MediaFile.request({ id: newId(), owner: { userId: user.userId, kind: user.kind }, ...input, now });
    const form = await this.storage.presignUpload({
      key: media.objectKey,
      contentType: media.contentType,
      size: media.size,
      expiresInSeconds: UPLOAD_TTL_SECONDS,
    });
    await this.media.add(media);
    return { mediaId: media.id, ...form, expiresAt: new Date(now.getTime() + UPLOAD_TTL_SECONDS * 1000).toISOString() };
  }
}
