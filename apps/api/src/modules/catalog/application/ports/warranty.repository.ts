import type { Warranty } from '../../domain/warranty.js';

export interface WarrantyRepository {
  /** The business's warranties, oldest first. */
  listForOrg(orgId: string): Promise<Warranty[]>;
  /** One of the business's warranties (never another business's). */
  get(orgId: string, id: string): Promise<Warranty | null>;
  /**
   * Saves a new warranty unless the business already has `max`. Counting and inserting happen
   * under a per-business lock, so two adds can't pass the limit.
   */
  create(warranty: Warranty, max: number): Promise<'saved' | 'too_many'>;
  /** Saves an edit if the warranty is still at `seenVersion`; false otherwise. */
  save(warranty: Warranty, seenVersion: number): Promise<boolean>;
  /** Deletes one of the business's warranties; false when there was none. */
  remove(orgId: string, id: string): Promise<boolean>;
}

export const WARRANTY_REPOSITORY = Symbol('WarrantyRepository');
