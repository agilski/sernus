/** A customer's saved providers (the heart): one row per customer and provider. */
export interface SavedProviderRepository {
  /** Saves it, or leaves it as it was (and its time) when already saved. */
  save(userId: string, orgId: string, at: Date): Promise<void>;
  remove(userId: string, orgId: string): Promise<void>;
  /** Provider ids, the newest saved first. */
  list(userId: string): Promise<string[]>;
  /** Which of these provider ids the customer saved. */
  among(userId: string, orgIds: readonly string[]): Promise<string[]>;
}

export const SAVED_PROVIDER_REPOSITORY = Symbol('SavedProviderRepository');
