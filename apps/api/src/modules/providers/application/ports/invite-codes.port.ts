/**
 * Invite codes (6 characters from INVITE_CODE_ALPHABET). The code is a secret: the database keeps
 * a keyed hash to find it and a sealed (encrypted) copy so a pending invite can be copied again;
 * never the code itself.
 */
export interface InviteCodes {
  generate(): string;
  hash(code: string): string;
  seal(code: string): string;
  open(sealed: string): string;
}

export const INVITE_CODES = Symbol('InviteCodes');
