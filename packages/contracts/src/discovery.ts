import { z } from 'zod';
import { ServiceType } from './catalog.js';
import { Id, UtcTimestamp } from './common.js';
import { QuoteListing, StandardListing } from './listings.js';

/** Providers per page of results. */
export const PROVIDER_PAGE_SIZE = 20;
/** Deepest page a search can ask for (10,000 results). */
export const MAX_PROVIDER_PAGE = 500;
/** Each kind of suggestion (categories, services, providers) lists at most this many. */
export const SUGGESTIONS_PER_KIND = 5;

/** Search text: trimmed; blank means no search. */
const searchText = z
  .string()
  .max(200)
  .transform((s) => s.trim())
  .pipe(z.string().max(80))
  .transform((s) => s || undefined);

/** Cities as a comma list of area ids, each once. */
const areaIdList = z
  .string()
  .transform((s) => s.split(',').filter(Boolean))
  .pipe(z.array(Id).max(20))
  .transform((ids) => [...new Set(ids)]);

/**
 * C02 Providers: live providers only, 20 a page. With an address (one of the customer's saved
 * addresses) the nearest come first and cards show the distance; without one, A–Z by name.
 * `areaIds` keeps providers whose service area includes any of those cities.
 */
export const ProviderSearchQuery = z.strictObject({
  categoryId: Id.optional(),
  areaIds: areaIdList.default([]),
  q: searchText.optional(),
  addressId: Id.optional(),
  page: z.coerce.number().int().min(1).max(MAX_PROVIDER_PAGE).default(1),
});
export type ProviderSearchQuery = z.infer<typeof ProviderSearchQuery>;

/** Profile → Saved providers: the distance needs a saved address, like search. */
export const SavedProvidersQuery = z.strictObject({ addressId: Id.optional() });
export type SavedProvidersQuery = z.infer<typeof SavedProvidersQuery>;

/** The profile of one provider, measured from one of the customer's saved addresses. */
export const ProviderProfileQuery = SavedProvidersQuery;
export type ProviderProfileQuery = SavedProvidersQuery;

/** Suggestions while typing in the search bar (recent searches stay on the device). */
export const SuggestionsQuery = z.strictObject({
  q: z
    .string()
    .max(200)
    .transform((s) => s.trim())
    .pipe(z.string().min(1).max(80)),
});
export type SuggestionsQuery = z.infer<typeof SuggestionsQuery>;

/** A provider photo for customers; links last an hour (`photoUrlsExpireAt`). */
export const PublicPhoto = z.object({ id: Id, url: z.url(), thumbnailUrl: z.url().nullable() });
export type PublicPhoto = z.infer<typeof PublicPhoto>;

/** Reviews arrive in Phase 10; until then every provider has none. */
export const RatingSummary = z.object({ average: z.number().min(1).max(5).nullable(), count: z.number().int().nonnegative() });
export type RatingSummary = z.infer<typeof RatingSummary>;

/** A provider in the results (C02 card). */
export const ProviderCard = z.object({
  id: Id,
  name: z.string(),
  categoryId: Id,
  /** The cities it serves. */
  areaIds: z.array(Id),
  coverPhoto: PublicPhoto.nullable(),
  profilePhoto: PublicPhoto.nullable(),
  photoUrlsExpireAt: UtcTimestamp.nullable(),
  /** Of its active services: `['quote']` alone shows "Quote only". */
  serviceTypes: z.array(ServiceType),
  /** From the picked address to the provider's base, in metres; null shows "Distance unknown". */
  distanceMeters: z.number().int().nonnegative().nullable(),
  rating: RatingSummary,
  /** Saved by the logged-in customer (the heart); false for guests. */
  saved: z.boolean(),
});
export type ProviderCard = z.infer<typeof ProviderCard>;

export const ProviderSearchResult = z.object({
  items: z.array(ProviderCard),
  page: z.number().int().min(1),
  hasMore: z.boolean(),
});
export type ProviderSearchResult = z.infer<typeof ProviderSearchResult>;

const publicMeta = { id: Id, description: z.string().nullable() };

/** An active service as customers see it (paused ones are hidden). */
export const PublicListing = z.discriminatedUnion('serviceType', [StandardListing.extend(publicMeta), QuoteListing.extend(publicMeta)]);
export type PublicListing = z.infer<typeof PublicListing>;

/** C02 provider profile: what any visitor sees of a live provider. */
export const PublicProviderProfile = z.object({
  id: Id,
  name: z.string(),
  details: z.string().nullable(),
  yearsExperience: z.number().int().nullable(),
  categoryId: Id,
  areaIds: z.array(Id),
  photos: z.object({ cover: PublicPhoto.nullable(), profile: PublicPhoto.nullable(), gallery: z.array(PublicPhoto) }),
  photoUrlsExpireAt: UtcTimestamp.nullable(),
  /** Only the links the provider turned on. */
  links: z.object({ website: z.string().nullable(), instagram: z.string().nullable(), facebook: z.string().nullable(), googleMaps: z.string().nullable() }),
  services: z.array(PublicListing),
  rating: RatingSummary,
  distanceMeters: z.number().int().nonnegative().nullable(),
  /**
   * Whether the provider serves the city of the picked address: false blocks Book now ("<provider>
   * doesn't serve your <address name> address"; Ask a question stays). Null when no address was picked.
   */
  servesAddress: z.boolean().nullable(),
  saved: z.boolean(),
  /** IANA zone of its hours. */
  timeZone: z.string(),
});
export type PublicProviderProfile = z.infer<typeof PublicProviderProfile>;

/** Categories, service titles and providers whose names contain the text (live providers only). */
export const ProviderSuggestions = z.object({
  categoryIds: z.array(Id),
  services: z.array(z.string()),
  providers: z.array(z.object({ id: Id, name: z.string() })),
});
export type ProviderSuggestions = z.infer<typeof ProviderSuggestions>;
