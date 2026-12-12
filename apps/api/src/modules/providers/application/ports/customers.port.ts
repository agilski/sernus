/** What discovery needs from identity's exported CustomerDirectory. */
export interface Customers {
  /** The customer's own saved address; null for anyone else's. */
  addressOf(userId: string, addressId: string): Promise<{ label: string; lat: number; lng: number } | null>;
  saveProvider(userId: string, orgId: string): Promise<void>;
  unsaveProvider(userId: string, orgId: string): Promise<void>;
  /** Provider ids, the newest saved first (live or not). */
  savedProviders(userId: string): Promise<string[]>;
  savedAmong(userId: string, orgIds: readonly string[]): Promise<Set<string>>;
}

export const CUSTOMERS = Symbol('Customers');
