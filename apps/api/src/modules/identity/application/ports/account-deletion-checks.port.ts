import type { AccountDeletionBlocker, UserKind } from '@sernus/contracts';

/** What other modules say about deleting an account (CA-19, GAP-13). */
export interface AccountDeletionChecks {
  /** The first thing that blocks deleting the account, or null. */
  blockerFor(user: { userId: string; kind: UserKind }): Promise<AccountDeletionBlocker | null>;
}

export const ACCOUNT_DELETION_CHECKS = Symbol('AccountDeletionChecks');
