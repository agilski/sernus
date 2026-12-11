import type { Area } from '../../domain/area.js';
import type { Category } from '../../domain/category.js';

export interface CategoryRepository {
  list(): Promise<Category[]>;
}

export interface AreaRepository {
  /** Every area, hidden ones too. */
  list(): Promise<Area[]>;
}

export const CATEGORY_REPOSITORY = Symbol('CategoryRepository');
export const AREA_REPOSITORY = Symbol('AreaRepository');
