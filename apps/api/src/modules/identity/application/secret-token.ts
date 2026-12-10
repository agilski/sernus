import { createHash, randomBytes } from 'node:crypto';

/**
 * A secret handed to a client once (sign-up attempt tokens, refresh tokens): 32 random bytes,
 * base64url (43 characters). Only its sha256 is stored, so a database leak gives nobody a usable token.
 */
export const newSecretToken = (): { token: string; hash: string } => {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashSecretToken(token) };
};

export const hashSecretToken = (token: string): string => createHash('sha256').update(token).digest('hex');
