import { Inject, Injectable } from '@nestjs/common';
import {
  PROVIDER_PAGE_SIZE,
  SUGGESTIONS_PER_KIND,
  type ProviderCard,
  type ProviderProfileQuery,
  type ProviderSearchQuery,
  type ProviderSearchResult,
  type ProviderSuggestions,
  type PublicPhoto,
  type PublicProviderProfile,
  type SavedProvidersQuery,
  type ServiceType,
  type SuggestionsQuery,
} from '@sernus/contracts';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { NotFoundError } from '../../../shared/domain/errors.js';
import { CATALOG, type CatalogPort } from './ports/catalog.port.js';
import { CUSTOMERS, type Customers } from './ports/customers.port.js';
import { PROVIDER_MEDIA, type ProviderMedia } from './ports/provider-media.port.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';
import { PROVIDER_SEARCH, type ListedProvider, type MapPoint, type ProviderSearch } from './ports/provider-search.port.js';

/** Service titles a text search looks through; past this many matches the rest are left out. */
export const MAX_SERVICE_MATCHES = 1000;
/** Reviews arrive in Phase 10. */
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

/** Cards for providers in the given order: photos, service types, the heart. */
const cardsFor = async (
  providers: readonly ListedProvider[],
  viewer: AuthUser | null,
  deps: { catalog: CatalogPort; media: ProviderMedia; customers: Customers },
): Promise<ProviderCard[]> => {
  const ids = providers.map((p) => p.id);
  const userId = customerOf(viewer);
  const [listings, saved, photos] = await Promise.all([
    deps.catalog.publicListingsOf(ids),
    userId ? deps.customers.savedAmong(userId, ids) : Promise.resolve(new Set<string>()),
    Promise.all(providers.map((p) => deps.media.publicPhotos(p.id, [p.coverMediaId, p.profileMediaId].filter((m): m is string => m !== null)))),
  ]);
  return providers.map((p, i) => {
    const { photos: links, expiresAt } = photos[i]!;
    const types = new Set((listings.get(p.id) ?? []).map((l) => l.serviceType));
    return {
      id: p.id,
      name: p.name,
      categoryId: p.categoryId,
      areaIds: p.areaIds,
      coverPhoto: (p.coverMediaId && links.get(p.coverMediaId)) || null,
      profilePhoto: (p.profileMediaId && links.get(p.profileMediaId)) || null,
      photoUrlsExpireAt: expiresAt,
      serviceTypes: (['standard', 'quote'] as const).filter((t: ServiceType) => types.has(t)),
      distanceMeters: p.distanceMeters,
      rating: NO_RATING,
      saved: saved.has(p.id),
    };
  });
};

/** C02 Providers: live providers, filtered and searched; nearest first from a saved address, else A–Z. */
@Injectable()
export class SearchProvidersUseCase {
  constructor(
    @Inject(PROVIDER_SEARCH) private readonly search: ProviderSearch,
    @Inject(CATALOG) private readonly catalog: CatalogPort,
    @Inject(PROVIDER_MEDIA) private readonly media: ProviderMedia,
    @Inject(CUSTOMERS) private readonly customers: Customers,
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
    const found = await this.search.search({
      categoryId: query.categoryId,
      areaIds: query.areaIds,
      text,
      from,
      offset: (query.page - 1) * PROVIDER_PAGE_SIZE,
      limit: PROVIDER_PAGE_SIZE + 1,
    });
    const page = found.slice(0, PROVIDER_PAGE_SIZE);
    return { items: await cardsFor(page, viewer, { catalog: this.catalog, media: this.media, customers: this.customers }), page: query.page, hasMore: found.length > PROVIDER_PAGE_SIZE };
  }
}

/** C02 provider profile: any visitor; 404 unless live, even by direct link. */
@Injectable()
export class GetPublicProfileUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(PROVIDER_SEARCH) private readonly search: ProviderSearch,
    @Inject(CATALOG) private readonly catalog: CatalogPort,
    @Inject(PROVIDER_MEDIA) private readonly media: ProviderMedia,
    @Inject(CUSTOMERS) private readonly customers: Customers,
  ) {}

  async execute(viewer: AuthUser | null, orgId: string, query: ProviderProfileQuery): Promise<PublicProviderProfile> {
    const org = await this.orgs.get(orgId);
    if (!org?.isPublic || !org.name || !org.categoryId) throw notFound();
    const address = await pickedAddress(this.customers, viewer, query.addressId);
    const userId = customerOf(viewer);
    const { coverMediaId, profileMediaId, galleryMediaIds } = org.photos;
    const [listed, listings, { photos, expiresAt }, addressArea, saved] = await Promise.all([
      address ? this.search.find([org.id], address) : Promise.resolve([]),
      this.catalog.publicListingsOf([org.id]),
      this.media.publicPhotos(org.id, [coverMediaId, profileMediaId, ...galleryMediaIds].filter((m): m is string => m !== null)),
      address ? this.catalog.areaAt(address.lat, address.lng) : Promise.resolve(null),
      userId ? this.customers.savedAmong(userId, [org.id]) : Promise.resolve(new Set<string>()),
    ]);
    const photo = (id: string | null): PublicPhoto | null => (id && photos.get(id)) || null;
    return {
      id: org.id,
      name: org.name,
      details: org.details,
      yearsExperience: org.yearsExperience,
      categoryId: org.categoryId,
      areaIds: org.areaIds,
      photos: {
        cover: photo(coverMediaId),
        profile: photo(profileMediaId),
        gallery: galleryMediaIds.map(photo).filter((p): p is PublicPhoto => p !== null),
      },
      photoUrlsExpireAt: expiresAt,
      links: org.publicLinks(),
      services: listings.get(org.id) ?? [],
      rating: NO_RATING,
      distanceMeters: listed[0]?.distanceMeters ?? null,
      servesAddress: address ? addressArea !== null && org.areaIds.includes(addressArea) : null,
      saved: saved.has(org.id),
      timeZone: org.timeZone,
    };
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
  ) {}

  async execute(viewer: AuthUser, query: SavedProvidersQuery): Promise<ProviderCard[]> {
    const from = await pickedAddress(this.customers, viewer, query.addressId);
    const ids = await this.customers.savedProviders(viewer.userId);
    if (ids.length === 0) return [];
    const byId = new Map((await this.search.find(ids, from)).map((p) => [p.id, p]));
    const live = ids.map((id) => byId.get(id)).filter((p): p is ListedProvider => p !== undefined);
    return cardsFor(live, viewer, { catalog: this.catalog, media: this.media, customers: this.customers });
  }
}
