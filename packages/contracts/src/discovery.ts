import { z } from 'zod';
import { PublicWarranty } from './warranty.js';
import { OngoingStatus } from './booking.js';
import { ServiceType } from './catalog.js';
import { Id, UtcTimestamp } from './common.js';
import { QuoteListing, StandardListing } from './listings.js';
import { LocalDate, TimeOfDay } from './providers.js';
import { TimeOfDayFilter } from './scheduling.js';

/** Providers per page of results. */
export const PROVIDER_PAGE_SIZE = 20;
/** Matches a search ranks by availability; past this many the rest are left out. */
export const MAX_RANKED_PROVIDERS = 1000;
/** Deepest page a search can ask for (all 1,000 ranked results). */
export const MAX_PROVIDER_PAGE = MAX_RANKED_PROVIDERS / PROVIDER_PAGE_SIZE;
/** The widest Distance filter a search takes, in km. */
export const MAX_SEARCH_KM = 100;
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

/** The When filter: a day on each provider's own calendar (weekend: Saturday and Sunday; on a Sunday, that Sunday). */
export const ProviderWhen = z.union([z.enum(['today', 'tomorrow', 'weekend']), LocalDate]);
export type ProviderWhen = z.infer<typeof ProviderWhen>;

/**
 * relevance: nearest first from an address, else A–Z; earliest: the first free slot in the window
 * first; rating: highest average first (more reviews first on a tie, unrated last); price: lowest
 * Book now price first (quote-only last). Every sort works inside the availability groups.
 */
export const ProviderSort = z.enum(['relevance', 'earliest', 'rating', 'price']);
export type ProviderSort = z.infer<typeof ProviderSort>;

/**
 * C02 Providers: live providers only, 20 a page. With an address (one of the customer's saved
 * addresses) the nearest come first and cards show the distance; without one, A–Z by name.
 * `areaIds` keeps providers whose service area includes any of those cities.
 *
 * Availability never hides a provider; it orders them: those with a free Book now slot in the
 * window first (the When days, else the next 7, within `timeOfDay`), then quote-only providers,
 * then full ones. `sort` defaults to earliest when `when` is given, else relevance.
 */
export const ProviderSearchQuery = z.strictObject({
  categoryId: Id.optional(),
  areaIds: areaIdList.default([]),
  q: searchText.optional(),
  addressId: Id.optional(),
  when: ProviderWhen.optional(),
  timeOfDay: TimeOfDayFilter.optional(),
  sort: ProviderSort.optional(),
  /** Only providers within this many km of the picked address; ignored without `addressId`. */
  maxKm: z.coerce.number().int().min(1).max(MAX_SEARCH_KM).optional(),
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

/** The rating from visible reviews (11.1): average to one decimal, null until the first review. */
export const RatingSummary = z.object({ average: z.number().min(1).max(5).nullable(), count: z.number().int().nonnegative() });
export type RatingSummary = z.infer<typeof RatingSummary>;

/** A provider in the results (C02 card). */
export const ProviderCard = z.object({
  id: Id,
  name: z.string(),
  categoryId: Id,
  /** The cities it serves. */
  areaIds: z.array(Id),
  /** The first gallery photo (there is no cover photo). */
  leadPhoto: PublicPhoto.nullable(),
  profilePhoto: PublicPhoto.nullable(),
  photoUrlsExpireAt: UtcTimestamp.nullable(),
  /** Of its active services: `['quote']` alone shows "Quote only". */
  serviceTypes: z.array(ServiceType),
  /** "From Rp 150.000": the lowest unit price of its Book now services; null when it has none (quote-only). */
  fromPrice: z.number().int().nonnegative().nullable(),
  /** From the picked address to the provider's base, in metres; null shows "Distance unknown". */
  distanceMeters: z.number().int().nonnegative().nullable(),
  /** IANA zone of its calendar: "Available today" and "From 10:30" are on its clock. */
  timeZone: z.string(),
  rating: RatingSummary,
  /** Saved by the logged-in customer (the heart); false for guests. */
  saved: z.boolean(),
  /**
   * A free Book now slot in the window (the When days, else the next 7 days, within the time of
   * day). False greys the card, except for quote-only providers (no slots to book), always false.
   */
  available: z.boolean(),
  /** The first free slot in the next 7 days ("Available today", "Next: Mon 23 Nov"); null shows "Full this week". Null for quote-only. */
  nextFreeSlot: UtcTimestamp.nullable(),
  /** Free slots in the window: "3 slots", "From 10:30", "1 slot left". Null for quote-only. */
  freeInWindow: z.object({ count: z.number().int().nonnegative(), first: UtcTimestamp.nullable() }).nullable(),
});
export type ProviderCard = z.infer<typeof ProviderCard>;

export const ProviderSearchResult = z.object({
  items: z.array(ProviderCard),
  page: z.number().int().min(1),
  hasMore: z.boolean(),
  /** Every match ("Show 8 providers"), up to MAX_RANKED_PROVIDERS. */
  total: z.number().int().nonnegative(),
});
export type ProviderSearchResult = z.infer<typeof ProviderSearchResult>;

const publicMeta = { id: Id, description: z.string().nullable() };

/** An active service as customers see it (paused ones are hidden). */
export const PublicListing = z.discriminatedUnion('serviceType', [StandardListing.extend(publicMeta), QuoteListing.extend(publicMeta)]);
export type PublicListing = z.infer<typeof PublicListing>;

/** The customer's booking or quote still going with a provider (one at most, DS-07). */
export const OngoingService = z.object({
  bookingId: Id,
  type: ServiceType,
  /** As booked; a custom quote request's project name. */
  serviceTitle: z.string(),
  status: OngoingStatus,
  scheduledAt: UtcTimestamp,
  allDay: z.boolean(),
});
export type OngoingService = z.infer<typeof OngoingService>;

/** C02 provider profile: what any visitor sees of a live provider. */
export const PublicProviderProfile = z.object({
  id: Id,
  name: z.string(),
  details: z.string().nullable(),
  yearsExperience: z.number().int().nullable(),
  categoryId: Id,
  areaIds: z.array(Id),
  /** The gallery leads the profile as a carousel (no cover photo). */
  photos: z.object({ profile: PublicPhoto.nullable(), gallery: z.array(PublicPhoto) }),
  photoUrlsExpireAt: UtcTimestamp.nullable(),
  /** Only the links the provider turned on. */
  links: z.object({ website: z.string().nullable(), instagram: z.string().nullable(), facebook: z.string().nullable(), googleMaps: z.string().nullable() }),
  services: z.array(PublicListing),
  /** The Warranty row under Provider details; empty hides it. */
  warranties: z.array(PublicWarranty),
  rating: RatingSummary,
  distanceMeters: z.number().int().nonnegative().nullable(),
  /**
   * Whether the provider serves the city of the picked address: false blocks Book now ("<provider>
   * doesn't serve your <address name> address"; Ask a question stays). Null when no address was picked.
   */
  servesAddress: z.boolean().nullable(),
  saved: z.boolean(),
  /**
   * The logged-in customer's booking or quote still going with this provider: Book now / Request a
   * quote become View booking (or View quote) and Chat ("You have an ongoing service", "AC cleaning ·
   * Fri 14 Nov, 10:30" or "New building AC setup · Quote requested"). Null otherwise.
   */
  ongoing: OngoingService.nullable(),
  /** Provider details → Team size: active members who take jobs ("6 technicians"). */
  teamSize: z.number().int().nonnegative(),
  /** Provider details → Member since: when Sernus first approved the business ("March 2022"). */
  memberSince: UtcTimestamp.nullable(),
  /** IANA zone of its hours. */
  timeZone: z.string(),
  /** Today's hours on its calendar; null when it doesn't open today (or it's a closed date). */
  openToday: z.object({ opens: TimeOfDay, closes: TimeOfDay }).nullable(),
  /** Within today's hours right now ("Open now"). */
  openNow: z.boolean(),
  /** The first free Book now slot in the next 7 days; null: full this week (or quote-only). */
  nextFreeSlot: UtcTimestamp.nullable(),
  /**
   * False while the business's bookings are paused (an admin fee statement unpaid 7 days past its due
   * date, 13.2): Book now and Request a quote are off; ongoing bookings and chat go on. The reason isn't shown.
   */
  acceptingBookings: z.boolean(),
  /**
   * The location line: the catalog area (city) its base pin is in, named by the app from `GET /areas`
   * ("Bekasi"); null when the pin is in no city Sernus knows.
   */
  cityAreaId: Id.nullable(),
  /** The provider's own Specialties chips; empty hides them. */
  specialties: z.array(z.string()),
  /** Stats: every Completed booking, Standard and Quote ("New" at 0). */
  jobsDone: z.number().int().nonnegative(),
  /**
   * Stats: the percentage (0–100, rounded down) of trips that reached the job without the Running late flag;
   * null before the first one ("—").
   */
  onTimeRate: z.number().int().min(0).max(100).nullable(),
});
export type PublicProviderProfile = z.infer<typeof PublicProviderProfile>;

/** Categories, service titles and providers whose names contain the text (live providers only). */
export const ProviderSuggestions = z.object({
  categoryIds: z.array(Id),
  services: z.array(z.string()),
  providers: z.array(z.object({ id: Id, name: z.string() })),
});
export type ProviderSuggestions = z.infer<typeof ProviderSuggestions>;
