import { Inject, Injectable } from '@nestjs/common';
import type { CreateAddressRequest, SavedAddress, UpdateAddressRequest } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { newId } from '../../../shared/domain/index.js';
import type { SavedAddressProps } from '../domain/address-book.js';
import { ADDRESS_BOOK_REPOSITORY, type AddressBookRepository } from './ports/address-book.repository.js';

const toSavedAddress = ({ id, label, address, lat, lng, note, isDefault }: SavedAddressProps): SavedAddress => ({
  id,
  label,
  address,
  lat,
  lng,
  note,
  isDefault,
});

/** A customer's saved addresses (CA-16): only their own; at most 10, exactly one default. */
@Injectable()
export class SavedAddressesUseCase {
  constructor(
    @Inject(ADDRESS_BOOK_REPOSITORY) private readonly books: AddressBookRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(userId: string): Promise<SavedAddress[]> {
    return (await this.books.read(userId)).addresses().map(toSavedAddress);
  }

  async add(userId: string, input: CreateAddressRequest): Promise<SavedAddress> {
    const id = newId();
    return toSavedAddress(await this.books.change(userId, (book) => book.add({ ...input, id, now: this.clock.now() })));
  }

  async update(userId: string, addressId: string, changes: UpdateAddressRequest): Promise<SavedAddress> {
    return toSavedAddress(await this.books.change(userId, (book) => book.update(addressId, changes, this.clock.now())));
  }

  async remove(userId: string, addressId: string): Promise<void> {
    await this.books.change(userId, (book) => book.remove(addressId));
  }
}
