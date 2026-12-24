import { z } from 'zod';
import { Id } from './common.js';
import { BriefFields, Category, CategorySlug, DoerTitle, DurationPreset, LocalizedText, ServiceType, WorkWord } from './catalog.js';

/**
 * Categories in S01 (13.3). Rule changes apply to every business in the category at once; a job
 * already On progress keeps the photo rule it started with, and a brief keeps its questions' wording.
 */
export const AdminCategory = Category.extend({
  version: z.number().int().nonnegative(),
  /** Businesses in this category now, in any state. */
  businesses: z.number().int().nonnegative(),
});
export type AdminCategory = z.infer<typeof AdminCategory>;

/** A new category starts with the AC rules (product.md → Category rules), at the end of the list. */
export const AdminCreateCategoryRequest = z.strictObject({ slug: CategorySlug, name: LocalizedText });
export type AdminCreateCategoryRequest = z.infer<typeof AdminCreateCategoryRequest>;

/** The whole category as the admin left it, with the version they saw (409 if it changed). Questions in order. */
export const AdminUpdateCategoryRequest = z.strictObject({
  version: z.number().int().nonnegative(),
  name: LocalizedText,
  workWord: WorkWord,
  doerTitle: DoerTitle,
  evidencePhotosRequired: z.boolean(),
  briefFields: BriefFields,
  durationPreset: DurationPreset,
  serviceTypes: z.array(ServiceType).min(1),
});
export type AdminUpdateCategoryRequest = z.infer<typeof AdminUpdateCategoryRequest>;

/** Every category's id once, in the new order, except Other (it always stays last). */
export const AdminCategoryOrderRequest = z.strictObject({
  ids: z
    .array(Id)
    .min(1)
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'Each category once' }),
});
export type AdminCategoryOrderRequest = z.infer<typeof AdminCategoryOrderRequest>;

/** Hide, show or delete: the version the admin saw. */
export const AdminCategoryVersionRequest = z.strictObject({ version: z.number().int().nonnegative() });
export type AdminCategoryVersionRequest = z.infer<typeof AdminCategoryVersionRequest>;
