import type { Listing } from '../../domain/listing.js';

export interface ListingRepository {
  /** The business's services, deleted ones left out, oldest first. */
  listForOrg(orgId: string): Promise<Listing[]>;
  /** One of the business's services (never another business's), deleted ones left out. */
  get(orgId: string, id: string): Promise<Listing | null>;
  /**
   * Saves a new service with its events, unless the business already has `max` services.
   * Counting and inserting happen under a per-business lock, so two adds can't pass the limit.
   */
  create(listing: Listing, max: number): Promise<'saved' | 'too_many'>;
  /** Saves an edit with its events if nobody saved the service since it was loaded (`version`). */
  save(listing: Listing): Promise<boolean>;
  /**
   * Saves a deletion unless it is the business's last service, under the same per-business lock,
   * so two deletes can't remove the last two at once.
   */
  remove(listing: Listing): Promise<'removed' | 'last' | 'conflict'>;
}

export const LISTING_REPOSITORY = Symbol('ListingRepository');
