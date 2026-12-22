import { Inject, Injectable } from '@nestjs/common';
import type { MediaPurpose, MediaStatus, PublicPhoto } from '@sernus/contracts';
import { ConflictError, NotFoundError } from '../../../shared/domain/errors.js';
import type { MediaSubject } from '../domain/media-file.js';
import { MediaAccessRules } from './media-access-rules.js';
import { MediaViews, storedKeysOf } from './media-views.js';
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
    private readonly views: MediaViews,
  ) {}

  /**
   * Links anyone may open, for files the calling module has made public (a live provider's photos):
   * only ready files attached to that subject with one of these purposes; the rest are left out.
   */
  async publicPhotos(
    subject: MediaSubject,
    mediaIds: readonly string[],
    purposes: readonly MediaPurpose[],
  ): Promise<{ photos: Map<string, PublicPhoto>; expiresAt: string | null }> {
    const photos = new Map<string, PublicPhoto>();
    let expiresAt: string | null = null;
    for (const media of await this.media.getMany([...new Set(mediaIds)])) {
      const ours = media.subject?.type === subject.type && media.subject.id === subject.id;
      if (!ours || !purposes.includes(media.purpose) || media.status !== 'ready') continue;
      const view = await this.views.of(media, true);
      if (!view.url) continue;
      photos.set(media.id, { id: media.id, url: view.url, thumbnailUrl: view.thumbnailUrl });
      expiresAt ??= view.urlExpiresAt;
    }
    return { photos, expiresAt };
  }

  /**
   * Links for files attached to subjects the calling module has already checked its reader may see
   * (each chat photo to its message): only files on that exact subject with one of these purposes;
   * a file not ready yet comes with its status and no link.
   */
  async attachedPhotos(
    subjectType: string,
    items: readonly { mediaId: string; subjectId: string }[],
    purposes: readonly MediaPurpose[],
  ): Promise<Map<string, { id: string; status: MediaStatus; url: string | null; thumbnailUrl: string | null; urlExpiresAt: string | null }>> {
    const wanted = new Map(items.map((i) => [i.mediaId, i.subjectId]));
    const out = new Map<string, { id: string; status: MediaStatus; url: string | null; thumbnailUrl: string | null; urlExpiresAt: string | null }>();
    for (const media of await this.media.getMany([...wanted.keys()])) {
      const ours = media.subject?.type === subjectType && media.subject.id === wanted.get(media.id);
      if (!ours || !purposes.includes(media.purpose)) continue;
      const view = await this.views.of(media, true);
      out.set(media.id, { id: media.id, status: view.status, url: view.url, thumbnailUrl: view.thumbnailUrl, urlExpiresAt: view.urlExpiresAt });
    }
    return new Map(items.flatMap((i) => (out.has(i.mediaId) ? [[i.mediaId, out.get(i.mediaId)!] as const] : [])));
  }

  /**
   * Every file attached to these subjects (one type) with one of these purposes, by subject, oldest
   * first, with links: for modules that keep no media ids (a report's files, 13.1). The caller checks
   * its reader may see the subjects.
   */
  async attachedTo(
    subjectType: string,
    subjectIds: readonly string[],
    purposes: readonly MediaPurpose[],
  ): Promise<Map<string, { id: string; status: MediaStatus; url: string | null; thumbnailUrl: string | null; urlExpiresAt: string | null }[]>> {
    const out = new Map<string, { id: string; status: MediaStatus; url: string | null; thumbnailUrl: string | null; urlExpiresAt: string | null }[]>();
    for (const media of await this.media.ofSubjects(subjectType, subjectIds)) {
      if (!media.subject || !purposes.includes(media.purpose)) continue;
      const view = await this.views.of(media, true);
      const list = out.get(media.subject.id) ?? [];
      list.push({ id: media.id, status: view.status, url: view.url, thumbnailUrl: view.thumbnailUrl, urlExpiresAt: view.urlExpiresAt });
      out.set(media.subject.id, list);
    }
    return out;
  }

  async attach(mediaId: string, input: { by: string; purposes: readonly MediaPurpose[]; subject: MediaSubject; uploadedFrom?: Date }): Promise<void> {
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
