import { Inject, Injectable } from '@nestjs/common';
import type { BriefFieldDefinition, ProviderListing, PublicListing, ServiceType } from '@sernus/contracts';
import { AREA_REPOSITORY, CATEGORY_REPOSITORY, type AreaRepository, type CategoryRepository } from './ports/catalog.repository.js';
import { listingView } from './listings.use-case.js';
import { LISTING_REPOSITORY, type ListingRepository } from './ports/listing.repository.js';

export interface ServiceForBooking {
  id: string;
  orgId: string;
  type: ServiceType;
  title: string;
  unitPrice: number | null;
  durationKind: 'hours' | 'full_day';
  durationHours: number | null;
  maxQuantity: number;
  /** Quote services: days of notice before the first date a customer can ask for (12.1). */
  minimumNoticeDays: number | null;
  active: boolean;
}

/** What other modules may ask the catalog (exported by CatalogModule); never its tables. */
@Injectable()
export class CatalogLookup {
  constructor(
    @Inject(CATEGORY_REPOSITORY) private readonly categories: CategoryRepository,
    @Inject(AREA_REPOSITORY) private readonly areas: AreaRepository,
    @Inject(LISTING_REPOSITORY) private readonly listings: ListingRepository,
  ) {}

  /** A category by id; `hidden` ones can't be picked by a business not already in them (13.3). */
  async category(id: string): Promise<{ id: string; slug: string; hidden: boolean } | null> {
    const found = (await this.categories.list()).find((c) => c.id === id);
    return found ? { id: found.id, slug: found.slug, hidden: found.hidden } : null;
  }

  /** A quote request's extra questions for this category (12.1); none for an unknown category. */
  async briefFieldsOf(categoryId: string | null): Promise<BriefFieldDefinition[]> {
    const found = (await this.categories.list()).find((c) => c.id === categoryId);
    return found?.rules.briefFields ?? [];
  }

  /** Whether finishing a job of this category needs work evidence photos (off for Massage); an unknown category uses the AC rules. */
  async evidencePhotosRequired(categoryId: string | null): Promise<boolean> {
    const found = (await this.categories.list()).find((c) => c.id === categoryId);
    return found?.rules.evidencePhotosRequired ?? true;
  }

  /** The ids a provider can't serve: unknown, hidden or not live yet. */
  async unavailableAreas(ids: readonly string[]): Promise<string[]> {
    const open = new Set((await this.areas.list()).filter((a) => a.isServed).map((a) => a.id));
    return ids.filter((id) => !open.has(id));
  }

  /** The ids Sernus hid (13.3): no longer a customer city filter. */
  async hiddenAreas(ids: readonly string[]): Promise<string[]> {
    const hidden = new Set((await this.areas.list()).filter((a) => a.hidden).map((a) => a.id));
    return ids.filter((id) => hidden.has(id));
  }

  /** The city a map point is in (a saved address, a provider's base); null outside every loaded boundary. */
  areaAt(lat: number, lng: number): Promise<string | null> {
    return this.areas.areaAt(lat, lng);
  }

  /** Setup step 3: the business has a service (paused ones count; deleted ones don't). */
  async hasListings(orgId: string): Promise<boolean> {
    return (await this.listings.listForOrg(orgId)).length > 0;
  }

  /** What customers see: each business's active services, oldest first (paused and deleted ones hidden). */
  async publicListingsOf(orgIds: readonly string[]): Promise<Map<string, PublicListing[]>> {
    const byOrg = new Map(orgIds.map((id) => [id, [] as PublicListing[]]));
    if (orgIds.length === 0) return byOrg;
    for (const listing of await this.listings.activeForOrgs(orgIds)) byOrg.get(listing.orgId)?.push({ ...listing.details, id: listing.id });
    return byOrg;
  }

  /** Active services whose title contains the text (any case), for search and suggestions. */
  servicesMatching(text: string, limit: number): Promise<{ orgId: string; title: string }[]> {
    return this.listings.findActiveByTitle(text, limit);
  }

  /** Categories whose name (in any language) contains the text, any case. */
  async categoriesMatching(text: string): Promise<string[]> {
    const needle = text.toLocaleLowerCase();
    return (await this.categories.list()).filter((c) => Object.values(c.name).some((name) => name?.toLocaleLowerCase().includes(needle))).map((c) => c.id);
  }

  /** A service as Book Now needs it, paused ones included (`active` false); null when deleted or unknown. */
  async serviceForBooking(id: string): Promise<ServiceForBooking | null> {
    const listing = await this.listings.getById(id);
    if (!listing) return null;
    const d = listing.details;
    return {
      id: listing.id,
      orgId: listing.orgId,
      type: d.serviceType,
      title: d.title,
      unitPrice: d.serviceType === 'standard' ? d.price : null,
      durationKind: d.duration.kind,
      durationHours: d.duration.kind === 'hours' ? d.duration.hours : null,
      maxQuantity: d.serviceType === 'standard' ? d.maxQuantity : 1,
      minimumNoticeDays: d.serviceType === 'quote' ? d.minimumNoticeDays : null,
      active: listing.status === 'active',
    };
  }

  /** The business's services as its team sees them (paused ones too), for the Sernus review. */
  async listingsOf(orgId: string): Promise<ProviderListing[]> {
    return (await this.listings.listForOrg(orgId)).map(listingView);
  }
}
