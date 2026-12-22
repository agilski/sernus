import type { MediaStatus } from '@sernus/contracts';
import type { MediaFile } from '../../domain/media-file.js';

/** What a conditional save expects the stored row to still be. */
export interface MediaExpectation {
  status: MediaStatus;
  /** Omitted: any subject. */
  subjectId?: string | null;
}

export interface MediaRepository {
  add(media: MediaFile): Promise<void>;
  get(id: string): Promise<MediaFile | null>;
  /** The files with these ids that exist, in no particular order. */
  getMany(ids: readonly string[]): Promise<MediaFile[]>;
  /** Files attached to these subjects of one type, oldest first. */
  ofSubjects(subjectType: string, subjectIds: readonly string[]): Promise<MediaFile[]>;
  /**
   * Saves the file and its events (outbox) only if it is still as `expected` (its status, and its
   * subject id when given: another request or worker may have moved it). Returns false when it wasn't.
   */
  save(media: MediaFile, expected: MediaExpectation): Promise<boolean>;
  /** Files to clean up: pending or rejected since before `staleBefore`, or ready and unused since before `unusedBefore`. */
  findAbandoned(input: { staleBefore: Date; unusedBefore: Date; limit: number }): Promise<MediaFile[]>;
  remove(id: string): Promise<void>;
  /** Deletes the row only if it still has this status and no subject; false when it changed. */
  removeIfUnused(media: MediaFile): Promise<boolean>;
}

export const MEDIA_REPOSITORY = Symbol('MediaRepository');
