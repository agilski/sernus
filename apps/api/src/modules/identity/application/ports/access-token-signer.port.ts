import type { UserKind } from '@sernus/contracts';

/** What an access token says: who, which kind of account, and which session (checked on every request). */
export interface AccessTokenClaims {
  userId: string;
  kind: UserKind;
  sessionId: string;
}

/** Signs and checks short-lived access tokens (JWT, 15 minutes). */
export interface AccessTokenSigner {
  sign(claims: AccessTokenClaims): Promise<{ token: string; expiresAt: Date }>;
  /**
   * The claims of a token this server signed. Throws UnauthorizedError `ACCESS_TOKEN_EXPIRED`
   * when it is past its time, else `UNAUTHENTICATED` for anything it can't trust.
   */
  verify(token: string): Promise<AccessTokenClaims>;
}

export const ACCESS_TOKEN_SIGNER = Symbol('AccessTokenSigner');
