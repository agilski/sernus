import type { Area } from '../../domain/area.js';
import type { AdminAuditRecord } from '../../../../shared/application/admin-audit.port.js';
import type { Category } from '../../domain/category.js';

export interface CategoryRepository {
  list(): Promise<Category[]>;
}

/**
 * Sernus's changes to categories (13.3), each written with its admin log entries in one
 * transaction. `save` and `delete` apply only over the version the category was read at
 * (else `ConflictError`); `create` refuses a slug in use (`CATEGORY_SLUG_TAKEN`).
 */
export interface CategoryWriter {
  get(id: string): Promise<Category | null>;
  create(category: Category, audit: AdminAuditRecord[]): Promise<void>;
  save(category: Category, audit: AdminAuditRecord[]): Promise<void>;
  delete(category: Category, audit: AdminAuditRecord[]): Promise<void>;
  /** New places in the list (every category), without touching versions. */
  reorder(order: { id: string; sortOrder: number }[], audit: AdminAuditRecord[]): Promise<void>;
}

export interface AreaRepository {
  /** Every area, hidden ones too. */
  list(): Promise<Area[]>;
  /** The id of the city whose boundary holds the point, or is within ~200 m of it (`BOUNDARY_TOLERANCE_DEGREES`); null outside every loaded boundary. */
  areaAt(lat: number, lng: number): Promise<string | null>;
}

/**
 * Sernus's changes to areas (13.3), each written with its admin log entries in one transaction.
 * `save` applies only over the version the area was read at (else `ConflictError`).
 */
export interface AreaWriter {
  get(id: string): Promise<Area | null>;
  save(area: Area, audit: AdminAuditRecord[]): Promise<void>;
  /** New places in the list (every area), without touching versions. */
  reorder(order: { id: string; sortOrder: number }[], audit: AdminAuditRecord[]): Promise<void>;
}

/**
 * How far outside a city's boundary a point still counts as in it: 0.002° is about 220 m on Java,
 * for map pins dropped on a border road and GPS drift. In degrees so the boundary index is used.
 */
export const BOUNDARY_TOLERANCE_DEGREES = 0.002;

export const CATEGORY_REPOSITORY = Symbol('CategoryRepository');
export const AREA_REPOSITORY = Symbol('AreaRepository');
export const CATEGORY_WRITER = Symbol('CategoryWriter');
export const AREA_WRITER = Symbol('AreaWriter');
