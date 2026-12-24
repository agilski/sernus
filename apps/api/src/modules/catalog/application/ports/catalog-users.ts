import { Injectable } from '@nestjs/common';

export interface CatalogUserSource {
  /** How many businesses (in any state) are in each category now; categories with none left out. */
  businessesByCategory(): Promise<Map<string, number>>;
  /** How many businesses (in any state) serve each area now; areas with none left out. */
  businessesByArea(): Promise<Map<string, number>>;
}

/**
 * Filled in by the providers module (which owns businesses and already depends on the catalog),
 * in `onModuleInit`: `users.use(source)`, like ListingOwners. Keeps the module dependency one way.
 */
@Injectable()
export class CatalogUsers implements CatalogUserSource {
  #source: CatalogUserSource | null = null;

  use(source: CatalogUserSource): void {
    if (this.#source) throw new Error('A catalog user source is already registered');
    this.#source = source;
  }

  businessesByCategory(): Promise<Map<string, number>> {
    return this.#registered().businessesByCategory();
  }

  businessesByArea(): Promise<Map<string, number>> {
    return this.#registered().businessesByArea();
  }

  #registered(): CatalogUserSource {
    if (!this.#source) throw new Error('No catalog user source registered (the providers module registers one)');
    return this.#source;
  }
}
