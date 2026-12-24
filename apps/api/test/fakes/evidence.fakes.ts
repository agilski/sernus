import type { EvidencePhotoRow, EvidenceSources, JobEvidenceAdded, JobEvidenceRepository } from '../../src/modules/booking/application/ports/job-evidence.port.js';

export class InMemoryEvidence implements JobEvidenceRepository {
  rows = new Map<string, EvidencePhotoRow[]>();
  notes = new Map<string, { note: string | null; by: string; at: Date }>();
  events: JobEvidenceAdded[] = [];
  locks: string[] = [];
  photoRules = new Map<string, boolean>();

  async lock(bookingId: string) {
    this.locks.push(bookingId);
  }
  async photos(bookingId: string) {
    return [...(this.rows.get(bookingId) ?? [])];
  }
  async addPhoto(bookingId: string, row: EvidencePhotoRow, event: JobEvidenceAdded) {
    this.rows.set(bookingId, [...(this.rows.get(bookingId) ?? []), row]);
    this.events.push(event);
  }
  async removePhoto(bookingId: string, mediaId: string) {
    const list = this.rows.get(bookingId) ?? [];
    if (!list.some((r) => r.mediaId === mediaId)) return false;
    this.rows.set(bookingId, list.filter((r) => r.mediaId !== mediaId));
    return true;
  }
  async note(bookingId: string) {
    return this.notes.get(bookingId)?.note ?? null;
  }
  async setNote(bookingId: string, note: string | null, by: string, at: Date) {
    this.notes.set(bookingId, { note, by, at });
  }
  async photosRule(bookingId: string) {
    return this.photoRules.get(bookingId) ?? null;
  }
  async setPhotosRule(bookingId: string, required: boolean) {
    this.photoRules.set(bookingId, required);
  }
}

/** Files the member uploaded (`uploads`: media id → uploader), the category rule per org. */
export class FakeEvidenceSources implements EvidenceSources {
  required = new Map<string, boolean>();
  uploads = new Map<string, string>();
  attached = new Map<string, string>();
  removed: string[] = [];

  async photosRequired(orgId: string) {
    return this.required.get(orgId) ?? true;
  }
  async attach(mediaId: string, by: string, bookingId: string) {
    if (this.uploads.get(mediaId) !== by || this.attached.has(mediaId)) return false;
    this.attached.set(mediaId, bookingId);
    return true;
  }
  async remove(mediaId: string) {
    this.removed.push(mediaId);
    this.attached.delete(mediaId);
  }
  async views(bookingId: string, mediaIds: readonly string[]) {
    return new Map(
      mediaIds
        .filter((id) => this.attached.get(id) === bookingId)
        .map((id) => [id, { id, status: 'ready' as const, url: `https://files/${id}`, thumbnailUrl: null, urlExpiresAt: '2026-12-20T04:00:00.000Z' }]),
    );
  }
}
