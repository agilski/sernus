import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { newId, RuleViolationError } from '../../../shared/domain/index.js';
import { MAX_SAVED_ADDRESSES } from '../domain/address-book.js';
import { ADDRESS_BOOK_REPOSITORY, type AddressBookRepository } from './ports/address-book.repository.js';
import { SAVED_PROVIDER_REPOSITORY, type SavedProviderRepository } from './ports/saved-provider.repository.js';

/**
 * What other modules may ask identity about a customer (exported by IdentityModule): one of their
 * saved addresses (search distance, out of area, Book Now), saving a new one from the booking form,
 * and their saved providers (the heart). The
 * providers module checks a provider is live before saving it.
 */
@Injectable()
export class CustomerDirectory {
  constructor(
    @Inject(ADDRESS_BOOK_REPOSITORY) private readonly books: AddressBookRepository,
    @Inject(SAVED_PROVIDER_REPOSITORY) private readonly saved: SavedProviderRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The customer's own saved address with this id; null for anyone else's or a removed one. */
  async addressOf(userId: string, addressId: string): Promise<{ label: string; address: string; lat: number; lng: number } | null> {
    const found = (await this.books.read(userId)).addresses().find((a) => a.id === addressId);
    return found ? { label: found.label, address: found.address, lat: found.lat, lng: found.lng } : null;
  }

  /** "Save this address for next time" from the booking form; false when they already have the most allowed. */
  async saveAddress(userId: string, address: { label: string; address: string; lat: number; lng: number }): Promise<boolean> {
    if ((await this.books.read(userId)).addresses().length >= MAX_SAVED_ADDRESSES) return false;
    try {
      await this.books.change(userId, (book) => book.add({ ...address, id: newId(), now: this.clock.now() }));
      return true;
    } catch (error) {
      // Another request filled the last place first.
      if (error instanceof RuleViolationError && error.code === 'ADDRESS_LIMIT') return false;
      throw error;
    }
  }

  saveProvider(userId: string, orgId: string): Promise<void> {
    return this.saved.save(userId, orgId, this.clock.now());
  }

  unsaveProvider(userId: string, orgId: string): Promise<void> {
    return this.saved.remove(userId, orgId);
  }

  /** Provider ids, the newest saved first. */
  savedProviders(userId: string): Promise<string[]> {
    return this.saved.list(userId);
  }

  async savedAmong(userId: string, orgIds: readonly string[]): Promise<Set<string>> {
    if (orgIds.length === 0) return new Set();
    return new Set(await this.saved.among(userId, orgIds));
  }
}
