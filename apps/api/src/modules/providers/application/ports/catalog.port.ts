import type { ProviderListing } from '@sernus/contracts';

/** What setup needs from the catalog module (its exported CatalogLookup). */
export interface CatalogPort {
  category(id: string): Promise<{ id: string; slug: string } | null>;
  /** The ids a provider can't serve: unknown, hidden or not live yet. */
  unavailableAreas(ids: readonly string[]): Promise<string[]>;
  /** Setup step 3: the business has a service. */
  hasListings(orgId: string): Promise<boolean>;
  /** The business's services (deleted ones left out), for the Sernus review. */
  listings(orgId: string): Promise<ProviderListing[]>;
}

export const CATALOG = Symbol('CatalogPort');
