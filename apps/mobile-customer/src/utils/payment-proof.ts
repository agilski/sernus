import { MEDIA_MAX_BYTES } from '@sernus/contracts';

/** A proof the customer picked: what the upload needs, plus the name the screen shows. */
export interface ProofFile {
  uri: string;
  name: string;
  mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  fileSize: number;
}

const BY_EXTENSION: Record<string, ProofFile['mimeType']> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf' };
const TYPES = new Set<string>(Object.values(BY_EXTENSION));

/** A picked document as a proof ("PNG, JPG or PDF, up to 10 MB"), or why it can't be one. The server checks again. */
export function proofFileOf(asset: { uri: string; name: string; mimeType?: string | null; size?: number | null }): ProofFile | 'wrongType' | 'tooBig' {
  const extension = asset.name.split('.').pop()?.toLowerCase() ?? '';
  const type = asset.mimeType && TYPES.has(asset.mimeType) ? asset.mimeType : asset.mimeType ? undefined : BY_EXTENSION[extension];
  if (!type) return 'wrongType';
  const size = asset.size ?? 0;
  if (size > MEDIA_MAX_BYTES) return 'tooBig';
  return { uri: asset.uri, name: asset.name, mimeType: type as ProofFile['mimeType'], fileSize: size };
}

/** A size in MB with one decimal, as the 10 MB limit counts them ("1.1"). */
export const proofSize = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(1);

/** An account number in groups of four, as the frame writes it ("8801 2345 67"). */
export const accountGroups = (number: string): string => number.replace(/\s+/g, '').replace(/(.{4})(?=.)/g, '$1 ');
