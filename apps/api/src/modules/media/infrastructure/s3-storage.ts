import {
  CopyObjectCommand,
  CreateBucketCommand,
  GetBucketLifecycleConfigurationCommand,
  PutBucketLifecycleConfigurationCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ServiceUnavailableException } from '@nestjs/common';
import type { StoragePort } from '../application/ports/storage.port.js';

export interface S3StorageConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** MinIO locally; Railway Buckets use virtual-hosted URLs (older ones say path style in their Credentials tab). */
  forcePathStyle: boolean;
}

const UPLOADS_RULE = 'expire-uploads';

const isNotFound = (error: unknown) =>
  error instanceof S3ServiceException && (error.$metadata.httpStatusCode === 404 || error.name === 'NotFound' || error.name === 'NoSuchKey');

/** Railway Buckets (Tigris) in staging and production, MinIO in development and CI. */
export class S3Storage implements StoragePort {
  readonly #client: S3Client;
  readonly #bucket: string;

  constructor(config: S3StorageConfig) {
    this.#bucket = config.bucket;
    this.#client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      // Only the checksums S3 requires: not every S3-compatible store accepts the SDK's default CRC32 headers.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async presignUpload({ key, contentType, size, expiresInSeconds }: { key: string; contentType: string; size: number; expiresInSeconds: number }) {
    // The policy pins the key, the Content-Type and the exact size: the storage refuses anything else.
    const { url, fields } = await createPresignedPost(this.#client, {
      Bucket: this.#bucket,
      Key: key,
      Fields: { 'Content-Type': contentType },
      Conditions: [['content-length-range', size, size]],
      Expires: expiresInSeconds,
    });
    return { url, fields };
  }

  presignDownload(key: string, expiresInSeconds: number) {
    return getSignedUrl(this.#client, new GetObjectCommand({ Bucket: this.#bucket, Key: key }), { expiresIn: expiresInSeconds });
  }

  async head(key: string) {
    try {
      const head = await this.#client.send(new HeadObjectCommand({ Bucket: this.#bucket, Key: key }));
      return { size: head.ContentLength ?? 0 };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async readStart(key: string, bytes: number) {
    const object = await this.#client.send(new GetObjectCommand({ Bucket: this.#bucket, Key: key, Range: `bytes=0-${bytes - 1}` }));
    return (await object.Body?.transformToByteArray()) ?? new Uint8Array();
  }

  async read(key: string) {
    const object = await this.#client.send(new GetObjectCommand({ Bucket: this.#bucket, Key: key }));
    return (await object.Body?.transformToByteArray()) ?? new Uint8Array();
  }

  async write(key: string, body: Uint8Array, contentType: string) {
    await this.#client.send(new PutObjectCommand({ Bucket: this.#bucket, Key: key, Body: body, ContentType: contentType }));
  }

  async copy(from: string, to: string, contentType: string) {
    // Keys are ids and fixed names only, so no escaping is needed.
    await this.#client.send(
      new CopyObjectCommand({ Bucket: this.#bucket, CopySource: `${this.#bucket}/${from}`, Key: to, ContentType: contentType, MetadataDirective: 'REPLACE' }),
    );
  }

  async remove(keys: readonly string[]) {
    // One request per key: plain DeleteObject is what every S3-compatible store supports.
    await Promise.all(keys.map((key) => this.#client.send(new DeleteObjectCommand({ Bucket: this.#bucket, Key: key }))));
  }

  /**
   * The bucket's only lifecycle rule: anything still in `uploads/` after `days` is deleted. A safety
   * net for the hourly clean-up (worker down, a failed delete); kept files all live under `media/`.
   * Replaces the bucket's rules, so lifecycle rules are managed here, not in a dashboard.
   */
  async expireUploads(days: number) {
    await this.#client.send(
      new PutBucketLifecycleConfigurationCommand({
        Bucket: this.#bucket,
        LifecycleConfiguration: { Rules: [{ ID: UPLOADS_RULE, Status: 'Enabled', Filter: { Prefix: 'uploads/' }, Expiration: { Days: days } }] },
      }),
    );
  }

  /** The bucket's expiry rules, for checks. */
  async lifecycleRules(): Promise<{ id: string; prefix: string; days: number }[]> {
    try {
      const { Rules = [] } = await this.#client.send(new GetBucketLifecycleConfigurationCommand({ Bucket: this.#bucket }));
      return Rules.map((r) => ({ id: r.ID ?? '', prefix: r.Filter?.Prefix ?? '', days: r.Expiration?.Days ?? 0 }));
    } catch (error) {
      if (error instanceof S3ServiceException && error.name === 'NoSuchLifecycleConfiguration') return [];
      throw error;
    }
  }

  /** Development and tests only: creates the bucket on a fresh MinIO. */
  async ensureBucket() {
    try {
      await this.#client.send(new HeadBucketCommand({ Bucket: this.#bucket }));
    } catch (error) {
      if (!isNotFound(error)) throw error;
      await this.#client.send(new CreateBucketCommand({ Bucket: this.#bucket }));
    }
  }
}

/** When S3_* isn't set: the API still starts, and media routes answer 503 STORAGE_UNAVAILABLE. */
export class UnconfiguredStorage implements StoragePort {
  #fail(): never {
    throw new ServiceUnavailableException({ code: 'STORAGE_UNAVAILABLE', message: 'File storage is not configured' });
  }
  presignUpload(): never { return this.#fail(); }
  presignDownload(): never { return this.#fail(); }
  head(): never { return this.#fail(); }
  readStart(): never { return this.#fail(); }
  read(): never { return this.#fail(); }
  write(): never { return this.#fail(); }
  copy(): never { return this.#fail(); }
  remove(): never { return this.#fail(); }
}
