import { Inject, Injectable } from '@nestjs/common';
import type { ProviderListing } from '@sernus/contracts';
import { AREA_REPOSITORY, CATEGORY_REPOSITORY, type AreaRepository, type CategoryRepository } from './ports/catalog.repository.js';
import { listingView } from './listings.use-case.js';
import { LISTING_REPOSITORY, type ListingRepository } from './ports/listing.repository.js';

/** What other modules may ask the catalog (exported by CatalogModule); never its tables. */
@Injectable()
export class CatalogLookup {
  constructor(
    @Inject(CATEGORY_REPOSITORY) private readonly categories: CategoryRepository,
    @Inject(AREA_REPOSITORY) private readonly areas: AreaRepository,
    @Inject(LISTING_REPOSITORY) private readonly listings: ListingRepository,
  ) {}

  async category(id: string): Promise<{ id: string; slug: string } | null> {
    const found = (await this.categories.list()).find((c) => c.id === id);
    return found ? { id: found.id, slug: found.slug } : null;
  }

  /** The ids a provider can't serve: unknown, hidden or not live yet. */
  async unavailableAreas(ids: readonly string[]): Promise<string[]> {
    const open = new Set((await this.areas.list()).filter((a) => a.isServed).map((a) => a.id));
    return ids.filter((id) => !open.has(id));
  }

  /** Setup step 3: the business has a service (paused ones count; deleted ones don't). */
  async hasListings(orgId: string): Promise<boolean> {
    return (await this.listings.listForOrg(orgId)).length > 0;
  }

  /** The business's services as its team sees them (paused ones too), for the Sernus review. */
  async listingsOf(orgId: string): Promise<ProviderListing[]> {
    return (await this.listings.listForOrg(orgId)).map(listingView);
  }
}
