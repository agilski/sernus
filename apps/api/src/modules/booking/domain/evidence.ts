import { JOB_EVIDENCE_PHOTOS_MAX, type BookingStatus } from '@sernus/contracts';
import { RuleViolationError } from '../../../shared/domain/errors.js';

/** A job's evidence as the rules need it: the category rule and the photos added so far. */
export interface EvidenceState {
  /** At least one photo to finish; false where the category has photos off (Massage: none at all). */
  photosRequired: boolean;
  photoIds: readonly string[];
}

/** Evidence changes only while On progress (owner decided 2026-12-19: locked from Finished). */
export const checkEditable = (status: BookingStatus): void => {
  if (status !== 'on_progress') throw new RuleViolationError('EVIDENCE_LOCKED', 'Work evidence can be changed only while the job is on progress', { status });
};

/** `add` a new photo, or `already` there (no change); refused past 10 or where photos are off. */
export const checkAddPhoto = (state: EvidenceState, mediaId: string): 'add' | 'already' => {
  if (!state.photosRequired) throw new RuleViolationError('PHOTOS_OFF', 'This category takes no work photos; add a note instead');
  if (state.photoIds.includes(mediaId)) return 'already';
  if (state.photoIds.length >= JOB_EVIDENCE_PHOTOS_MAX) throw new RuleViolationError('TOO_MANY_PHOTOS', `At most ${JOB_EVIDENCE_PHOTOS_MAX} photos`);
  return 'add';
};

/** Finished (9.1) needs at least one photo where the category requires them. */
export const finishMissesPhotos = (state: EvidenceState): boolean => state.photosRequired && state.photoIds.length === 0;
