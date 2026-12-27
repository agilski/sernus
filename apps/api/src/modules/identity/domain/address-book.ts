import { MAX_SAVED_ADDRESSES } from '@sernus/contracts';

import { NotFoundError, RuleViolationError } from '../../../shared/domain/index.js';

/** Product rule (decisions.md, 2026-12-10): up to 10 saved addresses (MAX_SAVED_ADDRESSES), exactly one default. */
export { MAX_SAVED_ADDRESSES };

export interface SavedAddressProps {
  id: string;
  userId: string;
  /** The customer's name for it ("Home", "Office"). */
  label: string;
  /** The address as typed or picked on the map. */
  address: string;
  /** The map point, required: distance and service-area checks need it. */
  lat: number;
  lng: number;
  /** For the provider ("Blue gate, next to the bakery"); null when none. */
  note: string | null;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AddressDetails {
  label: string;
  address: string;
  lat: number;
  lng: number;
  /** Blank or null means no note. */
  note?: string | null;
}

const cleanNote = (note: string | null | undefined): string | null => note?.trim() || null;

/**
 * A customer's saved addresses (CA-16): at most 10 and, when there is any, exactly one default
 * (filled in on the booking form). Read and saved whole, under a lock on the user, so two requests
 * at once can't both add the 10th address or both become the default.
 */
export class AddressBook {
  readonly #loaded: Map<string, SavedAddressProps>;
  #items: Map<string, SavedAddressProps>;

  private constructor(
    readonly userId: string,
    addresses: readonly SavedAddressProps[],
  ) {
    this.#loaded = new Map(addresses.map((a) => [a.id, { ...a }]));
    this.#items = new Map(addresses.map((a) => [a.id, { ...a }]));
  }

  static restore(userId: string, addresses: readonly SavedAddressProps[]): AddressBook {
    return new AddressBook(userId, addresses);
  }

  /** Default first, then newest first. */
  addresses(): SavedAddressProps[] {
    return [...this.#items.values()]
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.createdAt.getTime() - a.createdAt.getTime())
      .map((a) => ({ ...a }));
  }

  find(id: string): SavedAddressProps {
    const address = this.#items.get(id);
    if (!address) throw new NotFoundError('Address not found');
    return { ...address };
  }

  /** The first address is always the default. */
  add(input: AddressDetails & { id: string; makeDefault?: boolean; now: Date }): SavedAddressProps {
    if (this.#items.size >= MAX_SAVED_ADDRESSES) {
      throw new RuleViolationError('ADDRESS_LIMIT', `Up to ${MAX_SAVED_ADDRESSES} saved addresses`, { max: MAX_SAVED_ADDRESSES });
    }
    const { id, label, address, lat, lng, now } = input;
    const note = cleanNote(input.note);
    const isDefault = this.#items.size === 0 || input.makeDefault === true;
    if (isDefault) this.#clearDefault(now);
    this.#items.set(id, { id, userId: this.userId, label, address, lat, lng, note, isDefault, createdAt: now, updatedAt: now });
    return this.find(id);
  }

  /** `makeDefault: true` moves the default here; the default can't be unset, only moved. */
  update(id: string, changes: Partial<AddressDetails> & { makeDefault?: boolean }, now: Date): SavedAddressProps {
    const { makeDefault, note, ...rest } = changes;
    const details = note === undefined ? rest : { ...rest, note: cleanNote(note) };
    const current = this.find(id);
    if (makeDefault === false && current.isDefault) {
      throw new RuleViolationError('DEFAULT_ADDRESS_REQUIRED', 'Make another address the default instead');
    }
    if (makeDefault && !current.isDefault) this.#clearDefault(now);
    this.#items.set(id, { ...current, ...details, isDefault: current.isDefault || makeDefault === true, updatedAt: now });
    return this.find(id);
  }

  /** Removing the default makes the newest other address the default. */
  remove(id: string): void {
    const removed = this.find(id);
    this.#items.delete(id);
    if (!removed.isDefault) return;
    const next = this.addresses()[0];
    if (next) this.#items.set(next.id, { ...next, isDefault: true });
  }

  /** What to write: new rows, changed rows and removed ids since the book was read. */
  changes(): { created: SavedAddressProps[]; updated: SavedAddressProps[]; deleted: string[] } {
    const created: SavedAddressProps[] = [];
    const updated: SavedAddressProps[] = [];
    for (const item of this.#items.values()) {
      const before = this.#loaded.get(item.id);
      if (!before) created.push({ ...item });
      else if (JSON.stringify(before) !== JSON.stringify(item)) updated.push({ ...item });
    }
    const deleted = [...this.#loaded.keys()].filter((id) => !this.#items.has(id));
    return { created, updated, deleted };
  }

  #clearDefault(now: Date): void {
    for (const item of this.#items.values()) {
      if (item.isDefault) this.#items.set(item.id, { ...item, isDefault: false, updatedAt: now });
    }
  }
}
