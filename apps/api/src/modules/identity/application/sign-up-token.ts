import { createHash, randomBytes } from 'node:crypto';

/**
 * The secret for one sign-up attempt: 32 random bytes, base64url (43 characters). Only its
 * sha256 is stored, so a database leak gives nobody a usable token.
 */
export const newSignUpToken = (): { token: string; hash: string } => {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashSignUpToken(token) };
};

export const hashSignUpToken = (token: string): string => createHash('sha256').update(token).digest('hex');
