import { z } from 'zod';
import { Id, UtcTimestamp } from './common.js';
import { MediaStatus } from './media.js';

/** Most work evidence photos on one job (owner decided 2026-12-19). */
export const JOB_EVIDENCE_PHOTOS_MAX = 10;
export const JOB_NOTE_MAX = 1000;

/** On the way → On progress by the member on the job: the version the screen showed. */
export const StartJobRequest = z.object({ version: z.number().int().nonnegative() });
export type StartJobRequest = z.infer<typeof StartJobRequest>;

/** A `work_evidence` photo the member uploaded (media), added to the job while On progress. */
export const AddEvidencePhotoRequest = z.object({ mediaId: Id });
export type AddEvidencePhotoRequest = z.infer<typeof AddEvidencePhotoRequest>;

/** The note for the customer (optional): trimmed, blank clears it. */
export const EvidenceNoteRequest = z.object({
  note: z
    .string()
    .max(JOB_NOTE_MAX + 200)
    .nullable()
    .transform((n) => (n?.trim() ? n.trim() : null))
    .refine((n) => n === null || n.length <= JOB_NOTE_MAX, { message: `At most ${JOB_NOTE_MAX} characters` }),
});
export type EvidenceNoteRequest = z.infer<typeof EvidenceNoteRequest>;

export const EvidencePhoto = z.object({
  id: Id,
  status: MediaStatus,
  url: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  urlExpiresAt: UtcTimestamp.nullable(),
  addedAt: UtcTimestamp,
});
export type EvidencePhoto = z.infer<typeof EvidencePhoto>;

/**
 * A job's work evidence: photos in the order added and the note. `photosRequired` is the
 * category rule (at least one to finish; off for Massage, where photos aren't taken at all).
 * `editable` while On progress; locked from Finished, when the customer sees it.
 */
export const JobEvidence = z.object({
  bookingId: Id,
  photosRequired: z.boolean(),
  photos: z.array(EvidencePhoto),
  note: z.string().nullable(),
  editable: z.boolean(),
});
export type JobEvidence = z.infer<typeof JobEvidence>;
