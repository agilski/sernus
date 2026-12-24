import type { ProviderListing, PublicListing, PublicWarranty } from '@sernus/contracts';

/** What setup and discovery need from the catalog module (its exported CatalogLookup). */
export interface CatalogPort {
  category(id: string): Promise<{ id: string; slug: string; hidden: boolean } | null>;
  /** The ids a provider can't serve: unknown, hidden or not live yet. */
  unavailableAreas(ids: readonly string[]): Promise<string[]>;
  /** The ids Sernus hid: no longer a customer city filter (13.3). */
  hiddenAreas(ids: readonly string[]): Promise<string[]>;
  /** Setup step 3: the business has a service. */
  hasListings(orgId: string): Promise<boolean>;
  /** The business's services (deleted ones left out), for the Sernus review. */
  listings(orgId: string): Promise<ProviderListing[]>;
  /** The city a map point is in (within ~200 m of its boundary); null outside every loaded one. */
  areaAt(lat: number, lng: number): Promise<string | null>;
  /** Each business's active services (paused and deleted ones hidden). */
  publicListingsOf(orgIds: readonly string[]): Promise<Map<string, PublicListing[]>>;
  /** The business's warranties with the active services they cover (one covering none left out). */
  publicWarrantiesOf(orgId: string): Promise<PublicWarranty[]>;
  /** Active services whose title contains the text (any case), at most `limit`. */
  servicesMatching(text: string, limit: number): Promise<{ orgId: string; title: string }[]>;
  /** Categories whose name contains the text, any case. */
  categoriesMatching(text: string): Promise<string[]>;
}

export const CATALOG = Symbol('CatalogPort');
