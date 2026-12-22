import {
  MEDIA_MAX_BYTES,
  allowedContentTypes,
  type MediaContentType,
  type MediaPurpose,
  type MediaStatus,
  type UserKind,
} from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';

/**
 * Who may upload what. Whether a member's role may use the file (only the Owner gives a KTP) is
 * checked by the module that attaches it; this only keeps each account kind to its own purposes.
 * Sernus admins upload report files and their own refund proof (13.1).
 */
const UPLOADS_BY_KIND: Record<UserKind, ReadonlySet<MediaPurpose>> = {
  customer: new Set(['profile_photo', 'payment_proof', 'chat_photo', 'brief_file', 'booking_photo', 'report_file']),
  staff: new Set(['profile_photo', 'provider_photo', 'ktp', 'qris_code', 'payment_proof', 'work_evidence', 'chat_photo', 'report_file']),
  admin: new Set(['payment_proof', 'report_file']),
};

/** What a ready file belongs to, set by the module that uses it (`booking`, `chat_message`, …). */
export interface MediaSubject {
  type: string;
  id: string;
}

export type MediaUploaded = DomainEvent<
  'MediaUploaded',
  { mediaId: string; purpose: MediaPurpose; ownerId: string; contentType: MediaContentType }
>;

interface MediaFileProps {
  id: string;
  ownerId: string;
  purpose: MediaPurpose;
  status: MediaStatus;
  contentType: MediaContentType;
  size: number;
  objectKey: string;
  thumbnailKey: string | null;
  subject: MediaSubject | null;
  createdAt: Date;
  confirmedAt: Date | null;
  readyAt: Date | null;
}

const isPhoto = (type: MediaContentType) => type !== 'application/pdf';

/**
 * Where a file's bytes live. `uploads/` holds only files on their way in (pending, or a photo
 * waiting to be cleaned), so a bucket expiry rule can empty it; every kept file is under `media/`.
 */
export const mediaKeys = (id: string) => ({
  upload: `uploads/${id}`,
  photo: `media/${id}/full.webp`,
  thumbnail: `media/${id}/thumb.webp`,
  pdf: `media/${id}/file.pdf`,
});

/**
 * One uploaded file. The client gets a presigned form for `uploads/<id>` (pending), uploads straight
 * to the storage and confirms; a photo then waits for the worker to clean it (processing) and is
 * served only as the cleaned WebP copy (ready); a PDF is moved to `media/<id>/file.pdf` (ready).
 */
export class MediaFile extends AggregateRoot {
  private constructor(private props: MediaFileProps) {
    super();
  }

  static request(input: {
    id: string;
    owner: { userId: string; kind: UserKind };
    purpose: MediaPurpose;
    contentType: MediaContentType;
    size: number;
    now: Date;
  }): MediaFile {
    const { id, owner, purpose, contentType, size, now } = input;
    if (!UPLOADS_BY_KIND[owner.kind].has(purpose)) {
      throw new ForbiddenError(`A ${owner.kind} account can't upload a ${purpose}`, 'MEDIA_PURPOSE_NOT_ALLOWED');
    }
    if (!allowedContentTypes(purpose).includes(contentType)) {
      throw new RuleViolationError('MEDIA_TYPE_NOT_ALLOWED', `A ${purpose} can't be ${contentType}`);
    }
    if (!Number.isInteger(size) || size < 1 || size > MEDIA_MAX_BYTES) {
      throw new RuleViolationError('MEDIA_TOO_LARGE', 'A file must be 1 byte to 10 MB');
    }
    return new MediaFile({
      id,
      ownerId: owner.userId,
      purpose,
      status: 'pending',
      contentType,
      size,
      objectKey: mediaKeys(id).upload,
      thumbnailKey: null,
      subject: null,
      createdAt: now,
      confirmedAt: null,
      readyAt: null,
    });
  }

  static restore(props: MediaFileProps): MediaFile {
    return new MediaFile({ ...props });
  }

  get id() { return this.props.id; }
  get ownerId() { return this.props.ownerId; }
  get purpose() { return this.props.purpose; }
  get status() { return this.props.status; }
  get contentType() { return this.props.contentType; }
  get size() { return this.props.size; }
  get objectKey() { return this.props.objectKey; }
  get thumbnailKey() { return this.props.thumbnailKey; }
  get subject() { return this.props.subject; }
  get createdAt() { return this.props.createdAt; }
  get confirmedAt() { return this.props.confirmedAt; }
  get readyAt() { return this.props.readyAt; }
  get isPhoto() { return isPhoto(this.props.contentType); }

  /**
   * The stored file must be exactly what was announced: same size, and first bytes of the announced
   * type (the storage only checked the size and the declared Content-Type header).
   */
  confirm(stored: { size: number; sniffedType: MediaContentType | null }, now: Date): 'accepted' | 'rejected' {
    if (this.props.status === 'rejected') return 'rejected';
    if (this.props.status !== 'pending') return 'accepted';
    if (stored.size !== this.props.size || stored.sniffedType !== this.props.contentType) {
      this.props.status = 'rejected';
      return 'rejected';
    }
    this.props.confirmedAt = now;
    if (isPhoto(this.props.contentType)) {
      this.props.status = 'processing';
    } else {
      // The confirm step copies the PDF here before saving (see ConfirmUploadUseCase).
      this.props.status = 'ready';
      this.props.objectKey = mediaKeys(this.props.id).pdf;
      this.props.readyAt = now;
    }
    this.raise({
      type: 'MediaUploaded',
      occurredAt: now,
      payload: { mediaId: this.props.id, purpose: this.props.purpose, ownerId: this.props.ownerId, contentType: this.props.contentType },
    } satisfies MediaUploaded);
    return 'accepted';
  }

  /** The worker stored the cleaned photo and its thumbnail; the original is gone. */
  processed(output: { size: number }, now: Date): void {
    if (this.props.status !== 'processing') throw new RuleViolationError('MEDIA_NOT_PROCESSING', 'Only a photo being processed can be finished');
    this.props.status = 'ready';
    this.props.contentType = 'image/webp';
    this.props.size = output.size;
    this.props.objectKey = mediaKeys(this.props.id).photo;
    this.props.thumbnailKey = mediaKeys(this.props.id).thumbnail;
    this.props.readyAt = now;
  }

  /** The worker couldn't read the photo. */
  reject(): void {
    this.props.status = 'rejected';
  }

  /** Called by the module that uses the file, for the user who uploaded it. One subject per file. */
  /** `uploadedFrom`: the upload must have begun then or later (a photo taken on the spot, not an old one). */
  attach(input: { by: string; purposes: readonly MediaPurpose[]; subject: MediaSubject; uploadedFrom?: Date }): void {
    const { by, purposes, subject, uploadedFrom } = input;
    if (by !== this.props.ownerId) throw new ForbiddenError('Only the uploader can use this file');
    if (!purposes.includes(this.props.purpose)) {
      throw new RuleViolationError('MEDIA_WRONG_PURPOSE', `A ${this.props.purpose} can't be used here`);
    }
    if (this.props.status !== 'processing' && this.props.status !== 'ready') {
      throw new RuleViolationError('MEDIA_NOT_UPLOADED', 'The file was not uploaded');
    }
    if (uploadedFrom && this.props.createdAt < uploadedFrom) throw new RuleViolationError('MEDIA_TOO_OLD', 'This file was uploaded too early to be used here');
    const current = this.props.subject;
    if (current && (current.type !== subject.type || current.id !== subject.id)) {
      throw new RuleViolationError('MEDIA_IN_USE', 'The file is already used elsewhere');
    }
    this.props.subject = { ...subject };
  }
}

const startsWith = (bytes: Uint8Array, prefix: readonly number[], offset = 0) =>
  bytes.length >= offset + prefix.length && prefix.every((value, i) => bytes[offset + i] === value);
const ascii = (text: string) => Array.from({ length: text.length }, (_, i) => text.charCodeAt(i));

/** The type a file really is, from its first 12 bytes; null for anything we don't accept. */
export const sniffContentType = (bytes: Uint8Array): MediaContentType | null => {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'image/webp';
  if (startsWith(bytes, ascii('%PDF-'))) return 'application/pdf';
  return null;
};

/** How many first bytes `sniffContentType` needs. */
export const SNIFF_BYTES = 12;
