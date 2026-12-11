/**
 * The private object storage (Railway Buckets in staging and production, MinIO locally). Clients
 * upload and download straight to it with presigned requests; file bytes never pass through the
 * API process (only the worker reads photos, to clean them).
 */
export interface StoragePort {
  /**
   * A presigned POST form that only accepts this key, this Content-Type and exactly `size` bytes.
   * `fields` go into the form before the file.
   */
  presignUpload(input: { key: string; contentType: string; size: number; expiresInSeconds: number }): Promise<{
    url: string;
    fields: Record<string, string>;
  }>;
  /** A presigned GET for one object. */
  presignDownload(key: string, expiresInSeconds: number): Promise<string>;
  /** Size of a stored object, or null when there is none. */
  head(key: string): Promise<{ size: number } | null>;
  /** The first `bytes` bytes of an object. */
  readStart(key: string, bytes: number): Promise<Uint8Array>;
  read(key: string): Promise<Uint8Array>;
  write(key: string, body: Uint8Array, contentType: string): Promise<void>;
  /** Copies an object inside the bucket (no bytes through the API), setting its Content-Type. */
  copy(from: string, to: string, contentType: string): Promise<void>;
  /** Deletes the objects that exist; missing keys are fine. */
  remove(keys: readonly string[]): Promise<void>;
}

export const STORAGE = Symbol('StoragePort');
