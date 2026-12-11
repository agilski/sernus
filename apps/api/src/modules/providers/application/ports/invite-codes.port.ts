/**
 * Invite secrets: the code (6 characters from INVITE_CODE_ALPHABET) and the link token (128
 * bits, base64url). The database keeps a keyed hash of each to find it and a sealed (encrypted)
 * copy so a pending invite can be copied again; never the secret itself.
 */
export interface InviteCodes {
  generate(): string;
  generateLinkToken(): string;
  hash(code: string): string;
  seal(code: string): string;
  open(sealed: string): string;
}

export const INVITE_CODES = Symbol('InviteCodes');
