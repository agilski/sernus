import type { DomainEvent } from '../../src/shared/domain/domain-event.js';
import type { ListingRepository } from '../../src/modules/catalog/application/ports/listing.repository.js';
import { Listing } from '../../src/modules/catalog/domain/listing.js';
import type { WarrantyRepository } from '../../src/modules/catalog/application/ports/warranty.repository.js';
import { Warranty } from '../../src/modules/catalog/domain/warranty.js';

/** Services in memory, with the events their saves would put in the outbox. */
export class InMemoryListings implements ListingRepository {
  readonly rows = new Map<string, Listing>();
  readonly events: DomainEvent[] = [];
  /** Overrides the limit the use case passes. */
  max: number | null = null;
  /** The next `get` returns a copy saved by "someone else" right after it was read. */
  staleNextGet = false;

  async listForOrg(orgId: string) {
    return [...this.rows.values()].filter((l) => l.orgId === orgId && !l.deletedAt).map(copy);
  }

  async activeForOrgs(orgIds: readonly string[]) {
    return [...this.rows.values()].filter((l) => orgIds.includes(l.orgId) && !l.deletedAt && l.status === 'active').map(copy);
  }

  async findActiveByTitle(text: string, limit: number) {
    const needle = text.toLowerCase();
    return [...this.rows.values()]
      .filter((l) => !l.deletedAt && l.status === 'active' && l.details.title.toLowerCase().includes(needle))
      .slice(0, limit)
      .map((l) => ({ orgId: l.orgId, title: l.details.title }));
  }

  async getById(id: string) {
    const row = this.rows.get(id);
    return row && !row.deletedAt ? row : null;
  }

  async get(orgId: string, id: string) {
    const row = this.rows.get(id);
    if (!row || row.orgId !== orgId || row.deletedAt) return null;
    if (this.staleNextGet) {
      this.staleNextGet = false;
      const stale = copy(row);
      this.rows.set(id, Listing.restore({ ...snapshot(row), version: row.version + 1 }));
      return stale;
    }
    return copy(row);
  }

  async create(listing: Listing, max: number) {
    if ((await this.listForOrg(listing.orgId)).length >= (this.max ?? max)) return 'too_many' as const;
    this.store(listing);
    return 'saved' as const;
  }

  async save(listing: Listing) {
    const row = this.rows.get(listing.id);
    if (!row || row.version !== listing.version) return false;
    this.store(listing, listing.version + 1);
    return true;
  }

  async remove(listing: Listing) {
    const row = this.rows.get(listing.id);
    if (!row || row.version !== listing.version) return 'conflict' as const;
    if ((await this.listForOrg(listing.orgId)).length <= 1) return 'last' as const;
    this.store(listing, listing.version + 1);
    return 'removed' as const;
  }

  private store(listing: Listing, version = listing.version) {
    this.events.push(...listing.pullEvents());
    this.rows.set(listing.id, Listing.restore({ ...snapshot(listing), version }));
  }
}

const snapshot = (l: Listing) => ({
  id: l.id,
  orgId: l.orgId,
  details: l.details,
  status: l.status,
  createdAt: l.createdAt,
  updatedAt: l.updatedAt,
  deletedAt: l.deletedAt,
  version: l.version,
});
const copy = (l: Listing) => Listing.restore(snapshot(l));

export class InMemoryWarranties implements WarrantyRepository {
  readonly rows = new Map<string, Warranty>();
  /** The next `save` loses to "someone else" (the row moved on after it was read). */
  staleNextSave = false;

  async listForOrg(orgId: string) {
    return [...this.rows.values()].filter((w) => w.snapshot().orgId === orgId).map((w) => Warranty.restore(w.snapshot()));
  }

  async get(orgId: string, id: string) {
    const row = this.rows.get(id);
    return row && row.snapshot().orgId === orgId ? Warranty.restore(row.snapshot()) : null;
  }

  async create(warranty: Warranty, max: number) {
    if ((await this.listForOrg(warranty.snapshot().orgId)).length >= max) return 'too_many' as const;
    this.rows.set(warranty.id, Warranty.restore(warranty.snapshot()));
    return 'saved' as const;
  }

  async save(warranty: Warranty, seenVersion: number) {
    const row = this.rows.get(warranty.id);
    if (this.staleNextSave || !row || row.snapshot().version !== seenVersion) {
      this.staleNextSave = false;
      return false;
    }
    this.rows.set(warranty.id, Warranty.restore(warranty.snapshot()));
    return true;
  }

  async remove(orgId: string, id: string) {
    const row = this.rows.get(id);
    if (!row || row.snapshot().orgId !== orgId) return false;
    return this.rows.delete(id);
  }
}
