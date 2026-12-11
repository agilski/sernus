/** Display names from identity's exported AccountDirectory; null for a deleted or unknown account. */
export interface AccountNames {
  namesOf(userIds: readonly string[]): Promise<Map<string, string | null>>;
}

export const ACCOUNT_NAMES = Symbol('AccountNames');
