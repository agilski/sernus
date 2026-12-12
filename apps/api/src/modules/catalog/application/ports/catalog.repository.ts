import type { Area } from '../../domain/area.js';
import type { Category } from '../../domain/category.js';

export interface CategoryRepository {
  list(): Promise<Category[]>;
}

export interface AreaRepository {
  /** Every area, hidden ones too. */
  list(): Promise<Area[]>;
  /** The id of the city whose boundary holds the point, or is within ~200 m of it (`BOUNDARY_TOLERANCE_DEGREES`); null outside every loaded boundary. */
  areaAt(lat: number, lng: number): Promise<string | null>;
}

/**
 * How far outside a city's boundary a point still counts as in it: 0.002° is about 220 m on Java,
 * for map pins dropped on a border road and GPS drift. In degrees so the boundary index is used.
 */
export const BOUNDARY_TOLERANCE_DEGREES = 0.002;

export const CATEGORY_REPOSITORY = Symbol('CategoryRepository');
export const AREA_REPOSITORY = Symbol('AreaRepository');
