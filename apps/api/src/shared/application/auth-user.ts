import type { UserKind } from '@sernus/contracts';

/**
 * Who is calling, put on the request by the global auth guard (identity module) after it checked
 * the access token and its session. Controllers read it with `@CurrentUser()`; provider routes will
 * resolve `org_id` and role from the membership (roadmap 1.3), never from the request body.
 */
export interface AuthUser {
  userId: string;
  kind: UserKind;
  sessionId: string;
}
