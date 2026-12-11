import { Injectable } from '@nestjs/common';

/** What listings need to know about the business that owns them. */
export interface ListingOwner {
  /** Set in setup step 1; services follow the category's allowed types. */
  categoryId: string | null;
  /** False while Sernus reviews the business or after a rejection: nothing changes then. */
  editable: boolean;
}

export interface ListingOwnerSource {
  businessOf(orgId: string): Promise<ListingOwner | null>;
}

/**
 * Filled in by the providers module (which owns businesses and already depends on the catalog),
 * in `onModuleInit`: `owners.use(source)`. Keeps the module dependency one way.
 */
@Injectable()
export class ListingOwners implements ListingOwnerSource {
  #source: ListingOwnerSource | null = null;

  use(source: ListingOwnerSource): void {
    if (this.#source) throw new Error('A listing owner source is already registered');
    this.#source = source;
  }

  businessOf(orgId: string): Promise<ListingOwner | null> {
    if (!this.#source) throw new Error('No listing owner source registered (the providers module registers one)');
    return this.#source.businessOf(orgId);
  }
}
