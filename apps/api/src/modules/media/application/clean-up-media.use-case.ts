import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { storedKeysOf } from './media-views.js';
import { MEDIA_REPOSITORY, type MediaRepository } from './ports/media.repository.js';
import { STORAGE, type StoragePort } from './ports/storage.port.js';

const HOUR = 60 * 60 * 1000;
/** Upload URLs live 10 minutes, so a file still pending after an hour was abandoned. */
const STALE_AFTER = HOUR;
/** Long enough for a phone that was offline to send what it uploaded; then an unused file goes. */
const UNUSED_AFTER = 7 * 24 * HOUR;
const BATCH = 200;

/** Worker, hourly: deletes abandoned uploads, rejected files and files no module ever attached. */
@Injectable()
export class CleanUpMediaUseCase {
  constructor(
    @Inject(MEDIA_REPOSITORY) private readonly media: MediaRepository,
    @Inject(STORAGE) private readonly storage: StoragePort,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Returns how many files were deleted. */
  async execute(): Promise<number> {
    const now = this.clock.now().getTime();
    const abandoned = await this.media.findAbandoned({
      staleBefore: new Date(now - STALE_AFTER),
      unusedBefore: new Date(now - UNUSED_AFTER),
      limit: BATCH,
    });
    let removed = 0;
    for (const media of abandoned) {
      // Row first, and only if nobody confirmed or attached it meanwhile; then its objects.
      if (!(await this.media.removeIfUnused(media))) continue;
      await this.storage.remove(storedKeysOf(media));
      removed += 1;
    }
    return removed;
  }
}
