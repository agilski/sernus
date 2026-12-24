import { z } from 'zod';
import { Id, UtcTimestamp } from './common.js';
import { ProviderOrgStatus } from './roles.js';
import { Area, BriefFields, Category, CategorySlug, CategorySuggestionDeclineReason, DoerTitle, DurationPreset, LocalizedText, ServiceType, WorkWord } from './catalog.js';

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

/** A business in Other with the category it typed (13.3), oldest business first. */
export const AdminCategorySuggestion = z.object({
  orgId: Id,
  businessName: z.string().nullable(),
  status: ProviderOrgStatus,
  /** Provider-written: not translated. */
  suggestion: z.string(),
  createdAt: UtcTimestamp,
});
export type AdminCategorySuggestion = z.infer<typeof AdminCategorySuggestion>;

/** The suggestion as the admin saw it: if the business typed another meanwhile, 409. */
const SeenSuggestion = z.string().trim().min(1).max(60);

/**
 * Move the business out of Other into a listed category (to "add" one, create it first, then
 * merge into it). The Owner and Admins are told.
 */
export const AdminMergeSuggestionRequest = z.strictObject({ suggestion: SeenSuggestion, categoryId: Id });
export type AdminMergeSuggestionRequest = z.infer<typeof AdminMergeSuggestionRequest>;

/** The business stays in Other; the Owner and Admins are told the reason. */
export const AdminDeclineSuggestionRequest = z.strictObject({ suggestion: SeenSuggestion, reason: CategorySuggestionDeclineReason });
export type AdminDeclineSuggestionRequest = z.infer<typeof AdminDeclineSuggestionRequest>;

/** An area in S01 (13.3): hidden ones too, whether its boundary is loaded (needed to go live), and how many businesses serve it. */
export const AdminArea = Area.extend({
  hidden: z.boolean(),
  boundaryLoaded: z.boolean(),
  version: z.number().int().nonnegative(),
  businesses: z.number().int().nonnegative(),
});
export type AdminArea = z.infer<typeof AdminArea>;

/** Rename an area: the version seen and the whole name. New cities come by migration, with their boundary. */
export const AdminRenameAreaRequest = z.strictObject({ version: z.number().int().nonnegative(), name: LocalizedText });
export type AdminRenameAreaRequest = z.infer<typeof AdminRenameAreaRequest>;

/** Hide, show or go live: the version the admin saw. */
export const AdminAreaVersionRequest = z.strictObject({ version: z.number().int().nonnegative() });
export type AdminAreaVersionRequest = z.infer<typeof AdminAreaVersionRequest>;

/** Every area id once, in the new display order. */
export const AdminAreaOrderRequest = z.strictObject({
  ids: z
    .array(Id)
    .min(1)
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'Each area once' }),
});
export type AdminAreaOrderRequest = z.infer<typeof AdminAreaOrderRequest>;
