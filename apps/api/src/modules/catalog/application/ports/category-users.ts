import { Injectable } from '@nestjs/common';

export interface CategoryUserSource {
  /** How many businesses (in any state) are in each category now; categories with none left out. */
  businessesByCategory(): Promise<Map<string, number>>;
}

/**
 * Filled in by the providers module (which owns businesses and already depends on the catalog),
 * in `onModuleInit`: `users.use(source)`, like ListingOwners. Keeps the module dependency one way.
 */
@Injectable()
export class CategoryUsers implements CategoryUserSource {
  #source: CategoryUserSource | null = null;

  use(source: CategoryUserSource): void {
    if (this.#source) throw new Error('A category user source is already registered');
    this.#source = source;
  }

  businessesByCategory(): Promise<Map<string, number>> {
    if (!this.#source) throw new Error('No category user source registered (the providers module registers one)');
    return this.#source.businessesByCategory();
  }
}
