import type { AddressBook } from '../../domain/address-book.js';

/** Saved addresses (identity.saved_addresses). */
export interface AddressBookRepository {
  read(userId: string): Promise<AddressBook>;
  /**
   * Reads the book under a lock on the user, lets `change` edit it and writes what changed, in one
   * transaction: two requests at once take turns, so the limit and the single default hold.
   */
  change<T>(userId: string, change: (book: AddressBook) => T): Promise<T>;
}

export const ADDRESS_BOOK_REPOSITORY = Symbol('AddressBookRepository');
