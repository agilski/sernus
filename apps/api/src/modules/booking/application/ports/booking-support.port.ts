/** Sernus's admin fee as it stands now; each booking keeps a copy from its Submit. */
export interface AdminFeePolicy {
  current(): { amount: number; waived: boolean };
}
export const ADMIN_FEE_POLICY = Symbol('AdminFeePolicy');

/**
 * Per-month booking counters (the `NNNN` of `SRN-YYMM-NNNN`): the next number of `month` (`YYMM`),
 * from 1. Taken inside the booking's unit of work, so a booking that isn't saved leaves no gap.
 */
export interface ReferenceCounter {
  next(month: string): Promise<number>;
}
export const REFERENCE_COUNTER = Symbol('ReferenceCounter');

/** Display names from identity's exported AccountDirectory; null for a deleted or unknown account. */
export interface AccountNames {
  namesOf(userIds: readonly string[]): Promise<Map<string, string | null>>;
}
export const BOOKING_ACCOUNT_NAMES = Symbol('BookingAccountNames');
