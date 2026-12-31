import { BOOKING_FACTS, type BookingFacts } from '../../../shared/application/access/booking-facts.port.js';
import { REVIEW_FACTS, type ReviewFacts } from '../../../shared/application/access/review-facts.port.js';
import { TRIP_FACTS, type TripFacts } from '../../../shared/application/access/trip-facts.port.js';
import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_RANKED_PROVIDERS,
  PROVIDER_PAGE_SIZE,
  SUGGESTIONS_PER_KIND,
  type AvailabilityQuery,
  type ProviderAvailability,
  type ProviderCard,
  type ProviderProfileQuery,
  type ProviderSearchQuery,
  type ProviderSearchResult,
  type ProviderSuggestions,
  type ProviderWhen,
  type PublicListing,
  type PublicPhoto,
  type RatingSummary,
  type PublicProviderProfile,
  type SavedProvidersQuery,
  type ServiceType,
  type SuggestionsQuery,
} from '@sernus/contracts';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { NotFoundError } from '../../../shared/domain/errors.js';
import { AVAILABILITY, type AvailabilityPort, type AvailabilitySummary, type When } from './ports/availability.port.js';
import { CATALOG, type CatalogPort } from './ports/catalog.port.js';
import { CUSTOMERS, type Customers } from './ports/customers.port.js';
import { PROVIDER_MEDIA, type ProviderMedia } from './ports/provider-media.port.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';
import { PROVIDER_SEARCH, type ListedProvider, type MapPoint, type ProviderSearch } from './ports/provider-search.port.js';

/** Service titles a text search looks through; past this many matches the rest are left out. */
export const MAX_SERVICE_MATCHES = 1000;
/** A provider before its first visible review. */
const NO_RATING = { average: null, count: 0 };

const notFound = () => new NotFoundError('No such provider');

/** Only customers have saved addresses and hearts. */
const customerOf = (viewer: AuthUser | null) => (viewer?.kind === 'customer' ? viewer.userId : null);

/** The customer's own saved address picked in the header; 404 for anyone else's (or a guest's). */
const pickedAddress = async (customers: Customers, viewer: AuthUser | null, addressId: string | undefined) => {
  if (!addressId) return null;
  const userId = customerOf(viewer);
  const address = userId ? await customers.addressOf(userId, addressId) : null;
  if (!address) throw new NotFoundError('No such address');
  return address;
};

const takesBookings = (listings: readonly PublicListing[] | undefined) => (listings ?? []).some((l) => l.serviceType === 'standard');

/** The lowest unit price of the Book now services; null for quote-only. */
const fromPriceOf = (listings: readonly PublicListing[] | undefined): number | null => {
  const prices = (listings ?? []).flatMap((l) => (l.serviceType === 'standard' ? [l.price] : []));
  return prices.length > 0 ? Math.min(...prices) : null;
};

/** The When filter on each business's own calendar. */
const whenOf = (when: ProviderWhen | undefined): When | undefined =>
  when === undefined ? undefined : when === 'today' || when === 'tomorrow' || when === 'weekend' ? { kind: when } : { kind: 'date', date: when };

/** A card's availability: quote-only providers have no slots to book. */
const cardAvailability = (bookable: boolean, summary: AvailabilitySummary | undefined): Pick<ProviderCard, 'available' | 'nextFreeSlot' | 'freeInWindow'> => {
  if (!bookable) return { available: false, nextFreeSlot: null, freeInWindow: null };
  const window = summary?.window ?? { count: 0, first: null };
  return { available: window.count > 0, nextFreeSlot: summary?.nextFreeSlot ?? null, freeInWindow: window };
};

/** Cards for providers in the given order: photos, service types, availability, the heart. */
const cardsFor = async (
  providers: readonly ListedProvider[],
  viewer: AuthUser | null,
  deps: { catalog: CatalogPort; media: ProviderMedia; customers: Customers; reviews: ReviewFacts },
  known: { listings: Map<string, PublicListing[]>; availability: Map<string, AvailabilitySummary> },
): Promise<ProviderCard[]> => {
  const ids = providers.map((p) => p.id);
  const userId = customerOf(viewer);
  const [saved, photos, ratings] = await Promise.all([
    userId ? deps.customers.savedAmong(userId, ids) : Promise.resolve(new Set<string>()),
    Promise.all(providers.map((p) => deps.media.publicPhotos(p.id, [p.leadMediaId, p.profileMediaId].filter((m): m is string => m !== null)))),
    ids.length > 0 ? deps.reviews.ratingsOf(ids) : Promise.resolve(new Map<string, RatingSummary>()),
  ]);
  return providers.map((p, i) => {
    const { photos: links, expiresAt } = photos[i]!;
    const listings = known.listings.get(p.id);
    const types = new Set((listings ?? []).map((l) => l.serviceType));
    return {
      id: p.id,
      name: p.name,
      categoryId: p.categoryId,
      areaIds: p.areaIds,
      leadPhoto: (p.leadMediaId && links.get(p.leadMediaId)) || null,
      profilePhoto: (p.profileMediaId && links.get(p.profileMediaId)) || null,
      photoUrlsExpireAt: expiresAt,
      serviceTypes: (['standard', 'quote'] as const).filter((t: ServiceType) => types.has(t)),
      fromPrice: fromPriceOf(listings),
      distanceMeters: p.distanceMeters,
      timeZone: p.timeZone,
      rating: ratings.get(p.id) ?? NO_RATING,
      saved: saved.has(p.id),
      ...cardAvailability(takesBookings(listings), known.availability.get(p.id)),
    };
  });
};

/** Free first, then quote-only (nothing to book), then full. */
const rankOf = (bookable: boolean, summary: AvailabilitySummary | undefined) => (!bookable ? 1 : (summary?.window.count ?? 0) > 0 ? 0 : 2);

/**
 * C02 Providers: live providers, filtered and searched; nearest first from a saved address, else
 * A–Z. Availability orders them (free, quote-only, full; never hidden), so every match up to
 * MAX_RANKED_PROVIDERS is ranked and the page is cut after.
 */
@Injectable()
export class SearchProvidersUseCase {
  constructor(
    @Inject(PROVIDER_SEARCH) private readonly search: ProviderSearch,
    @Inject(CATALOG) private readonly catalog: CatalogPort,
    @Inject(PROVIDER_MEDIA) private readonly media: ProviderMedia,
    @Inject(CUSTOMERS) private readonly customers: Customers,
    @Inject(AVAILABILITY) private readonly availability: AvailabilityPort,
    @Inject(REVIEW_FACTS) private readonly reviews: ReviewFacts,
  ) {}

  async execute(viewer: AuthUser | null, query: ProviderSearchQuery): Promise<ProviderSearchResult> {
    const from: MapPoint | null = await pickedAddress(this.customers, viewer, query.addressId);
    const text = query.q
      ? {
          text: query.q,
          orgIds: [...new Set((await this.catalog.servicesMatching(query.q, MAX_SERVICE_MATCHES)).map((m) => m.orgId))],
          categoryIds: await this.catalog.categoriesMatching(query.q),
        }
      : undefined;
    // A city Sernus hid is no filter any more (13.3); picked alone it matches nobody, not everybody.
    const hidden = new Set(query.areaIds.length > 0 ? await this.catalog.hiddenAreas(query.areaIds) : []);
    const areaIds = query.areaIds.filter((id) => !hidden.has(id));
    if (query.areaIds.length > 0 && areaIds.length === 0) return { items: [], page: query.page, hasMore: false, total: 0 };
    const matched = await this.search.search({
      categoryId: query.categoryId,
      areaIds,
      text,
      from,
      offset: 0,
      limit: MAX_RANKED_PROVIDERS,
    });
    // The Distance filter needs a picked address; without one it is ignored.
    const maxMeters = from && query.maxKm ? query.maxKm * 1000 : null;
    const found = maxMeters === null ? matched : matched.filter((p) => p.distanceMeters !== null && p.distanceMeters <= maxMeters);
    const ids = found.map((p) => p.id);
    const [listings, availability, ratings] = await Promise.all([
      this.catalog.publicListingsOf(ids),
      this.availability.summaries(ids, { when: whenOf(query.when), timeOfDay: query.timeOfDay }),
      query.sort === 'rating' && ids.length > 0 ? this.reviews.ratingsOf(ids) : Promise.resolve(new Map<string, RatingSummary>()),
    ]);
    const sort = query.sort ?? (query.when ? 'earliest' : 'relevance');
    const ranked = found
      .map((p, order) => {
        const summary = availability.get(p.id);
        const providerListings = listings.get(p.id);
        return {
          p,
          order,
          rank: rankOf(takesBookings(providerListings), summary),
          first: summary?.window.first ?? null,
          price: fromPriceOf(providerListings),
          rating: ratings.get(p.id) ?? NO_RATING,
        };
      })
      .sort(
        (a, b) =>
          a.rank - b.rank ||
          (sort === 'earliest' ? byFirst(a.first, b.first) : sort === 'rating' ? byRating(a.rating, b.rating) : sort === 'price' ? byPrice(a.price, b.price) : 0) ||
          a.order - b.order,
      );
    const offset = (query.page - 1) * PROVIDER_PAGE_SIZE;
    const page = ranked.slice(offset, offset + PROVIDER_PAGE_SIZE).map((r) => r.p);
    return {
      items: await cardsFor(page, viewer, { catalog: this.catalog, media: this.media, customers: this.customers, reviews: this.reviews }, { listings, availability }),
      page: query.page,
      hasMore: ranked.length > offset + PROVIDER_PAGE_SIZE,
      total: ranked.length,
    };
  }
}

/** Higher average first, then more reviews; unrated after. */
const byRating = (a: RatingSummary, b: RatingSummary) =>
  a.average === b.average ? b.count - a.count : a.average === null ? 1 : b.average === null ? -1 : b.average - a.average;

/** Lower price first; no price (quote-only) after. */
const byPrice = (a: number | null, b: number | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a - b);

/** Earlier first slot first; providers without one keep their place after. */
const byFirst = (a: string | null, b: string | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1);

/** C02 provider profile: any visitor; 404 unless live, even by direct link. */
@Injectable()
export class GetPublicProfileUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(PROVIDER_SEARCH) private readonly search: ProviderSearch,
    @Inject(CATALOG) private readonly catalog: CatalogPort,
    @Inject(PROVIDER_MEDIA) private readonly media: ProviderMedia,
    @Inject(CUSTOMERS) private readonly customers: Customers,
    @Inject(AVAILABILITY) private readonly availability: AvailabilityPort,
    @Inject(BOOKING_FACTS) private readonly bookings: BookingFacts,
    @Inject(REVIEW_FACTS) private readonly reviews: ReviewFacts,
    @Inject(TRIP_FACTS) private readonly trips: TripFacts,
  ) {}

  async execute(viewer: AuthUser | null, orgId: string, query: ProviderProfileQuery): Promise<PublicProviderProfile> {
    const org = await this.orgs.get(orgId);
    if (!org?.isPublic || !org.name || !org.categoryId) throw notFound();
    const address = await pickedAddress(this.customers, viewer, query.addressId);
    const userId = customerOf(viewer);
    const { profileMediaId, galleryMediaIds } = org.photos;
    const base = org.location;
    const [listed, listings, { photos, expiresAt }, addressArea, saved, availability, ongoing, ratings, warranties, teamSize, cityAreaId, jobsDone, arrivals] = await Promise.all([
      address ? this.search.find([org.id], address) : Promise.resolve([]),
      this.catalog.publicListingsOf([org.id]),
      this.media.publicPhotos(org.id, [profileMediaId, ...galleryMediaIds].filter((m): m is string => m !== null)),
      address ? this.catalog.areaAt(address.lat, address.lng) : Promise.resolve(null),
      userId ? this.customers.savedAmong(userId, [org.id]) : Promise.resolve(new Set<string>()),
      this.availability.summaries([org.id], {}),
      userId ? this.bookings.ongoingWith(userId, org.id) : Promise.resolve(null),
      this.reviews.ratingsOf([org.id]),
      this.catalog.publicWarrantiesOf(org.id),
      this.orgs.countJobTakers(org.id),
      base ? this.catalog.areaAt(base.lat, base.lng) : Promise.resolve(null),
      this.bookings.completedCount(org.id),
      this.trips.arrivalsOf(org.id),
    ]);
    const summary = availability.get(org.id);
    const services = listings.get(org.id) ?? [];
    const photo = (id: string | null): PublicPhoto | null => (id && photos.get(id)) || null;
    return {
      id: org.id,
      name: org.name,
      details: org.details,
      yearsExperience: org.yearsExperience,
      categoryId: org.categoryId,
      areaIds: org.areaIds,
      photos: {
        profile: photo(profileMediaId),
        gallery: galleryMediaIds.map(photo).filter((p): p is PublicPhoto => p !== null),
      },
      photoUrlsExpireAt: expiresAt,
      links: org.publicLinks(),
      services,
      warranties,
      rating: ratings.get(org.id) ?? NO_RATING,
      distanceMeters: listed[0]?.distanceMeters ?? null,
      servesAddress: address ? addressArea !== null && org.areaIds.includes(addressArea) : null,
      saved: saved.has(org.id),
      ongoing,
      teamSize,
      memberSince: org.approvedAt?.toISOString() ?? null,
      timeZone: org.timeZone,
      openToday: summary?.openToday ?? null,
      openNow: summary?.openNow ?? false,
      nextFreeSlot: org.acceptsBookings && takesBookings(services) ? (summary?.nextFreeSlot ?? null) : null,
      acceptingBookings: org.acceptsBookings,
      cityAreaId,
      specialties: org.specialties,
      jobsDone,
      // Rounded down, so 100% means every trip was on time.
      onTimeRate: arrivals.trips > 0 ? Math.floor((arrivals.onTime * 100) / arrivals.trips) : null,
    };
  }
}

/** The booking form's date and time pickers: free slots by day for a live provider (any visitor). */
@Injectable()
export class GetAvailabilityUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(AVAILABILITY) private readonly availability: AvailabilityPort,
  ) {}

  async execute(orgId: string, query: AvailabilityQuery): Promise<ProviderAvailability> {
    if (!(await this.orgs.get(orgId))?.isPublic) throw notFound();
    const result = await this.availability.daysFor(orgId, query);
    if (!result) throw notFound();
    return result;
  }
}

/** Suggestions while typing: categories, service titles of live providers, live provider names. */
@Injectable()
export class SuggestProvidersUseCase {
  constructor(
    @Inject(PROVIDER_SEARCH) private readonly search: ProviderSearch,
    @Inject(CATALOG) private readonly catalog: CatalogPort,
  ) {}

  async execute({ q }: SuggestionsQuery): Promise<ProviderSuggestions> {
    const [categoryIds, matches, providers] = await Promise.all([
      this.catalog.categoriesMatching(q),
      this.catalog.servicesMatching(q, 100),
      this.search.namesMatching(q, SUGGESTIONS_PER_KIND),
    ]);
    const live = new Set(await this.search.liveAmong([...new Set(matches.map((m) => m.orgId))]));
    const services = new Map<string, string>();
    for (const { orgId, title } of matches) {
      const key = title.toLocaleLowerCase();
      if (live.has(orgId) && !services.has(key)) services.set(key, title);
    }
    return { categoryIds: categoryIds.slice(0, SUGGESTIONS_PER_KIND), services: [...services.values()].slice(0, SUGGESTIONS_PER_KIND), providers };
  }
}

/** The heart on cards and profiles (customers). Only a live provider can be saved. */
@Injectable()
export class SaveProviderUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(CUSTOMERS) private readonly customers: Customers,
  ) {}

  async save(viewer: AuthUser, orgId: string): Promise<void> {
    if (!(await this.orgs.get(orgId))?.isPublic) throw notFound();
    await this.customers.saveProvider(viewer.userId, orgId);
  }

  /** Works whatever the provider's status, so a hidden provider can still be removed. */
  async unsave(viewer: AuthUser, orgId: string): Promise<void> {
    await this.customers.unsaveProvider(viewer.userId, orgId);
  }
}

/** Profile → Saved providers: newest saved first; providers that aren't live are left out (and kept). */
@Injectable()
export class ListSavedProvidersUseCase {
  constructor(
    @Inject(PROVIDER_SEARCH) private readonly search: ProviderSearch,
    @Inject(CATALOG) private readonly catalog: CatalogPort,
    @Inject(PROVIDER_MEDIA) private readonly media: ProviderMedia,
    @Inject(CUSTOMERS) private readonly customers: Customers,
    @Inject(AVAILABILITY) private readonly availability: AvailabilityPort,
    @Inject(REVIEW_FACTS) private readonly reviews: ReviewFacts,
  ) {}

  async execute(viewer: AuthUser, query: SavedProvidersQuery): Promise<ProviderCard[]> {
    const from = await pickedAddress(this.customers, viewer, query.addressId);
    const ids = await this.customers.savedProviders(viewer.userId);
    if (ids.length === 0) return [];
    const byId = new Map((await this.search.find(ids, from)).map((p) => [p.id, p]));
    const live = ids.map((id) => byId.get(id)).filter((p): p is ListedProvider => p !== undefined);
    const liveIds = live.map((p) => p.id);
    const [listings, availability] = await Promise.all([this.catalog.publicListingsOf(liveIds), this.availability.summaries(liveIds, {})]);
    return cardsFor(live, viewer, { catalog: this.catalog, media: this.media, customers: this.customers, reviews: this.reviews }, { listings, availability });
  }
}
