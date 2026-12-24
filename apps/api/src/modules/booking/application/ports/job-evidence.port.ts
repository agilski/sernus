import type { MediaStatus } from '@sernus/contracts';
import type { DomainEvent } from '../../../../shared/domain/index.js';

export interface EvidencePhotoRow {
  mediaId: string;
  addedBy: string;
  addedAt: Date;
}

/** A photo was added to a job's evidence (ids only): the member activity log. */
export type JobEvidenceAdded = DomainEvent<'JobEvidenceAdded', { bookingId: string; orgId: string; mediaId: string; actorId: string }>;

/** A job's evidence rows (booking schema). Writes join the caller's unit of work. */
export interface JobEvidenceRepository {
  /** Locks the booking's row for this unit of work, so evidence and a status change don't cross. */
  lock(bookingId: string): Promise<void>;
  photos(bookingId: string): Promise<EvidencePhotoRow[]>;
  addPhoto(bookingId: string, row: EvidencePhotoRow, event: JobEvidenceAdded): Promise<void>;
  /** False when the photo isn't on this job. */
  removePhoto(bookingId: string, mediaId: string): Promise<boolean>;
  note(bookingId: string): Promise<string | null>;
  setNote(bookingId: string, note: string | null, by: string, at: Date): Promise<void>;
  /** The category's photo rule copied when the job started (13.3); null for a job started before that. */
  photosRule(bookingId: string): Promise<boolean | null>;
  setPhotosRule(bookingId: string, required: boolean): Promise<void>;
}
export const JOB_EVIDENCE_REPOSITORY = Symbol('JobEvidenceRepository');

export interface EvidencePhotoView {
  id: string;
  status: MediaStatus;
  url: string | null;
  thumbnailUrl: string | null;
  urlExpiresAt: string | null;
}

/** The category rule (providers + catalog) and the files (media). */
export interface EvidenceSources {
  /** At least one photo to finish; false where the category has photos off. */
  photosRequired(orgId: string): Promise<boolean>;
  /** Attaches the member's own uploaded `work_evidence` file to the job; false when it can't be. */
  attach(mediaId: string, by: string, bookingId: string): Promise<boolean>;
  /** Deletes a removed photo's file. */
  remove(mediaId: string): Promise<void>;
  views(bookingId: string, mediaIds: readonly string[]): Promise<Map<string, EvidencePhotoView>>;
}
export const EVIDENCE_SOURCES = Symbol('EvidenceSources');
