import type { DomainEvent } from '../../src/shared/domain/domain-event.js';
import { MediaFile } from '../../src/modules/media/domain/media-file.js';
import { UnreadableImageError, type ImageCleaner } from '../../src/modules/media/application/ports/image-cleaner.port.js';
import type { MediaExpectation, MediaRepository } from '../../src/modules/media/application/ports/media.repository.js';
import type { StoragePort } from '../../src/modules/media/application/ports/storage.port.js';

const copy = (media: MediaFile) =>
  MediaFile.restore({
    id: media.id,
    ownerId: media.ownerId,
    purpose: media.purpose,
    status: media.status,
    contentType: media.contentType,
    size: media.size,
    objectKey: media.objectKey,
    thumbnailKey: media.thumbnailKey,
    subject: media.subject ? { ...media.subject } : null,
    createdAt: media.createdAt,
    confirmedAt: media.confirmedAt,
    readyAt: media.readyAt,
  });

export class InMemoryMedia implements MediaRepository {
  readonly rows = new Map<string, MediaFile>();
  readonly events: DomainEvent[] = [];

  async add(media: MediaFile) {
    this.rows.set(media.id, copy(media));
  }

  async get(id: string) {
    const row = this.rows.get(id);
    return row ? copy(row) : null;
  }

  async getMany(ids: readonly string[]) {
    return (await Promise.all(ids.map((id) => this.get(id)))).filter((m): m is MediaFile => m !== null);
  }

  async ofSubjects(subjectType: string, subjectIds: readonly string[]) {
    const all = await this.getMany([...this.rows.keys()]);
    return all.filter((m) => m.subject?.type === subjectType && subjectIds.includes(m.subject.id));
  }

  async save(media: MediaFile, expected: MediaExpectation) {
    const row = this.rows.get(media.id);
    if (!row || row.status !== expected.status) return false;
    if (expected.subjectId !== undefined && (row.subject?.id ?? null) !== expected.subjectId) return false;
    this.rows.set(media.id, copy(media));
    this.events.push(...media.pullEvents());
    return true;
  }

  async findAbandoned({ staleBefore, unusedBefore, limit }: { staleBefore: Date; unusedBefore: Date; limit: number }) {
    return [...this.rows.values()]
      .filter(
        (m) =>
          ((m.status === 'pending' || m.status === 'rejected') && m.createdAt < staleBefore) ||
          (m.status === 'ready' && m.subject === null && m.createdAt < unusedBefore),
      )
      .slice(0, limit)
      .map(copy);
  }

  async remove(id: string) {
    this.rows.delete(id);
  }

  async removeIfUnused(media: MediaFile) {
    const row = this.rows.get(media.id);
    if (!row || row.status !== media.status || row.subject !== null) return false;
    this.rows.delete(media.id);
    return true;
  }
}

/** Objects in memory; presigned URLs are fake strings naming the key. */
export class FakeStorage implements StoragePort {
  readonly objects = new Map<string, { body: Uint8Array; contentType: string }>();
  readonly uploads: { key: string; contentType: string; size: number; expiresInSeconds: number }[] = [];

  async presignUpload(input: { key: string; contentType: string; size: number; expiresInSeconds: number }) {
    this.uploads.push({ ...input });
    return { url: 'https://storage.test/bucket', fields: { key: input.key, Policy: 'policy' } };
  }

  async presignDownload(key: string, expiresInSeconds: number) {
    return `https://storage.test/bucket/${key}?expires=${expiresInSeconds}`;
  }

  async head(key: string) {
    const object = this.objects.get(key);
    return object ? { size: object.body.length } : null;
  }

  async readStart(key: string, bytes: number) {
    return (await this.read(key)).slice(0, bytes);
  }

  async read(key: string) {
    const object = this.objects.get(key);
    if (!object) throw new Error(`No object ${key}`);
    return object.body;
  }

  async write(key: string, body: Uint8Array, contentType: string) {
    this.objects.set(key, { body, contentType });
  }

  async copy(from: string, to: string, contentType: string) {
    const object = this.objects.get(from);
    if (!object) throw new Error(`No object ${from}`);
    this.objects.set(to, { body: object.body, contentType });
  }

  async remove(keys: readonly string[]) {
    for (const key of keys) this.objects.delete(key);
  }

  /** What a client's direct upload does. */
  put(key: string, body: Uint8Array, contentType = 'application/octet-stream') {
    this.objects.set(key, { body, contentType });
  }
}

/** "Cleans" a JPEG into two marked buffers; anything else is unreadable. */
export class FakeImageCleaner implements ImageCleaner {
  async clean(original: Uint8Array) {
    if (original[0] !== 0xff || original[1] !== 0xd8) throw new UnreadableImageError();
    return { full: new TextEncoder().encode('RIFF....WEBPfull'), thumb: new TextEncoder().encode('RIFF....WEBPthumb') };
  }
}

/** A JPEG-looking file of `size` bytes (signature first). */
export const jpegBytes = (size = 2_000) => {
  const bytes = new Uint8Array(size);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return bytes;
};

/** A PDF-looking file of `size` bytes. */
export const pdfBytes = (size = 3_000) => {
  const bytes = new Uint8Array(size);
  bytes.set(new TextEncoder().encode('%PDF-1.7\n'));
  return bytes;
};
