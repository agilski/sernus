import { describe, expect, it } from 'vitest';
import { AddEvidencePhotoRequest, EvidenceNoteRequest, JOB_EVIDENCE_PHOTOS_MAX, JOB_NOTE_MAX, JobEvidence, StartJobRequest } from './job.js';
import { MemberActivityKind } from './team.js';

const ID = '0190a000-0000-7000-8000-0000000000b1';
const AT = '2026-12-20T03:00:00.000Z';

describe('job work (8.2)', () => {
  it('up to 10 evidence photos and a note of up to 1,000 characters', () => {
    expect(JOB_EVIDENCE_PHOTOS_MAX).toBe(10);
    expect(JOB_NOTE_MAX).toBe(1000);
  });

  it('starting the job sends the version seen', () => {
    expect(StartJobRequest.parse({ version: 3 })).toEqual({ version: 3 });
    expect(() => StartJobRequest.parse({})).toThrow();
  });

  it('a photo is an uploaded file id', () => {
    expect(AddEvidencePhotoRequest.parse({ mediaId: ID })).toEqual({ mediaId: ID });
    expect(() => AddEvidencePhotoRequest.parse({ mediaId: 'x' })).toThrow();
  });

  it('the note is trimmed; blank clears it; too long is refused', () => {
    expect(EvidenceNoteRequest.parse({ note: '  Cleaned both units  ' })).toEqual({ note: 'Cleaned both units' });
    expect(EvidenceNoteRequest.parse({ note: '   ' })).toEqual({ note: null });
    expect(EvidenceNoteRequest.parse({ note: null })).toEqual({ note: null });
    expect(() => EvidenceNoteRequest.parse({ note: 'x'.repeat(1001) })).toThrow();
  });

  it('the evidence lists photos in the order added, with the category rule', () => {
    const evidence = {
      bookingId: ID,
      photosRequired: true,
      photos: [{ id: ID, status: 'ready', url: 'https://x/y', thumbnailUrl: null, urlExpiresAt: AT, addedAt: AT }],
      note: null,
      editable: true,
    };
    expect(JobEvidence.parse(evidence)).toEqual(evidence);
  });

  it('the activity log has the job steps', () => {
    for (const kind of ['trip_started', 'job_started', 'evidence_added']) expect(MemberActivityKind.parse(kind)).toBe(kind);
  });
});
