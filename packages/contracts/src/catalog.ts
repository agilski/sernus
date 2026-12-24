import { z } from 'zod';
import { Id } from './common.js';
import type { Locale } from './identity.js';

/** Launch categories, seeded by the catalog migration. Sernus admins add more later. */
export const LAUNCH_CATEGORIES = ['ac', 'stove', 'massage', 'event_organizer'] as const;

/**
 * Where a provider goes when its category isn't listed yet: it types a suggestion that Sernus
 * checks, and keeps the AC rules until Sernus moves it to the new category.
 */
export const OTHER_CATEGORY = 'other';

/** A stable code for a category or an area: lowercase words joined by `_` (`event_organizer`). */
export const Slug = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
export type Slug = z.infer<typeof Slug>;
export const CategorySlug = Slug;
export type CategorySlug = Slug;

/**
 * Why Sernus didn't add a business's "Other" suggestion (13.3): a code only, worded by the apps.
 * The business stays in Other and can suggest again.
 */
export const CategorySuggestionDeclineReason = z.enum(['existing_fits', 'not_offered', 'unclear', 'other']);
export type CategorySuggestionDeclineReason = z.infer<typeof CategorySuggestionDeclineReason>;

/** Standard Service (Book Now) or Service by Quote (Request a Quote). Also the booking's type. */
export const ServiceType = z.enum(['standard', 'quote']);
export type ServiceType = z.infer<typeof ServiceType>;

/**
 * Text Sernus writes in the admin (category and area names), per language. English is required;
 * a missing language falls back to it. Rules below are codes instead, translated by the apps.
 */
export const LocalizedText = z.object({ en: z.string().trim().min(1).max(60), id: z.string().trim().min(1).max(60).optional() });
export type LocalizedText = z.infer<typeof LocalizedText>;

export const localized = (text: LocalizedText, locale: Locale): string => text[locale] ?? text.en;

/**
 * The word a provider reads for the work (menu, buttons, statuses: "My sessions", "Start event").
 * In code the work is always `job`; this is a display label only.
 */
export const WorkWord = z.enum(['job', 'session', 'event']);
export type WorkWord = z.infer<typeof WorkWord>;

/** Who does the work, as shown ("Your therapist"). The note title follows it ("Therapist's note"). In code: `operator`. */
export const DoerTitle = z.enum(['technician', 'therapist', 'person_in_charge']);
export type DoerTitle = z.infer<typeof DoerTitle>;

/** What a brief field takes. More types (a choice list, a date) can be added when Sernus needs them. */
export const BriefFieldType = z.enum(['number', 'text']);
export type BriefFieldType = z.infer<typeof BriefFieldType>;

/**
 * One extra question a quote request asks for this category, on top of dates, location, budget and
 * notes: number of units (AC, Stove), guest count (Event Organizer). Seeded now; Sernus admins
 * edit them later. A quote brief stores the answers under each `key`, so keep keys stable.
 */
export const BriefFieldDefinition = z
  .object({
    key: Slug,
    type: BriefFieldType,
    label: LocalizedText,
    required: z.boolean(),
    /** Number fields only. */
    min: z.number().int().nonnegative().optional(),
    max: z.number().int().positive().optional(),
  })
  .refine((f) => f.type === 'number' || (f.min === undefined && f.max === undefined), { message: 'Only number fields have limits', path: ['min'] })
  .refine((f) => f.min === undefined || f.max === undefined || f.min <= f.max, { message: 'min is above max', path: ['min'] });
export type BriefFieldDefinition = z.infer<typeof BriefFieldDefinition>;

export const MAX_BRIEF_FIELDS = 10;

export const BriefFields = z
  .array(BriefFieldDefinition)
  .max(MAX_BRIEF_FIELDS)
  .refine((fields) => new Set(fields.map((f) => f.key)).size === fields.length, { message: 'Brief field keys must be unique' });

/** How a service's duration is entered: in hours, or as a full day. */
export const DurationPreset = z.enum(['hours', 'full_day']);
export type DurationPreset = z.infer<typeof DurationPreset>;

/** A category and its rules (product.md → Category rules). */
export const Category = z.object({
  id: Id,
  slug: CategorySlug,
  name: LocalizedText,
  workWord: WorkWord,
  doerTitle: DoerTitle,
  /** Finishing needs at least one work evidence photo (off for Massage: privacy). */
  evidencePhotosRequired: z.boolean(),
  /** Extra questions of a quote brief, in order; none for Massage. */
  briefFields: BriefFields,
  durationPreset: DurationPreset,
  /** Service types a provider in this category may offer. */
  serviceTypes: z.array(ServiceType).min(1),
  /**
   * Hidden by Sernus (13.3): no Home tile and new businesses can't pick it; businesses already in
   * it keep working (and still need its words), so it stays in this list.
   */
  hidden: z.boolean(),
});
export type Category = z.infer<typeof Category>;

/** `live`: providers serve it and customers can pick it. `coming_soon`: shown, not selectable. */
export const AreaStatus = z.enum(['live', 'coming_soon']);
export type AreaStatus = z.infer<typeof AreaStatus>;

/** A city Sernus serves or will serve. Hidden areas are left out of every list. */
export const Area = z.object({
  id: Id,
  slug: Slug,
  name: LocalizedText,
  status: AreaStatus,
});
export type Area = z.infer<typeof Area>;
