import type { Area, Category, ProviderCard, ProviderSearchResult, PublicListing, PublicProviderProfile, PublicReview, PublicReviewPage } from '@sernus/contracts';

/** Builders for search tests (C02): pass what a test changes. */

export const AC = '0190a000-0000-7000-8000-0000000000c1';
export const MASSAGE = '0190a000-0000-7000-8000-0000000000c2';
export const BEKASI = '0190a000-0000-7000-8000-0000000000e1';
export const JAKARTA = '0190a000-0000-7000-8000-0000000000e2';

export const aCategory = (changes: Partial<Category> = {}): Category => ({
  id: AC,
  slug: 'ac',
  name: { en: 'AC' },
  workWord: 'job',
  doerTitle: 'technician',
  evidencePhotosRequired: true,
  briefFields: [],
  durationPreset: 'hours',
  serviceTypes: ['standard', 'quote'],
  hidden: false,
  ...changes,
});

export const anArea = (changes: Partial<Area> = {}): Area => ({ id: BEKASI, slug: 'bekasi', name: { en: 'Bekasi' }, status: 'live', ...changes });

export const aCard = (changes: Partial<ProviderCard> = {}): ProviderCard => ({
  id: '0190a000-0000-7000-8000-0000000000b1',
  name: 'AC Teknik Jaya',
  categoryId: AC,
  areaIds: [BEKASI],
  leadPhoto: null,
  profilePhoto: null,
  photoUrlsExpireAt: null,
  serviceTypes: ['standard'],
  fromPrice: 150_000,
  distanceMeters: 2800,
  timeZone: 'Asia/Jakarta',
  rating: { average: 4.9, count: 31 },
  saved: false,
  available: true,
  nextFreeSlot: null,
  freeInWindow: { count: 0, first: null },
  ...changes,
});

export const aResult = (items: ProviderCard[], changes: Partial<ProviderSearchResult> = {}): ProviderSearchResult => ({
  items,
  page: 1,
  hasMore: false,
  total: items.length,
  ...changes,
});

export const PROVIDER = '0190a000-0000-7000-8000-0000000000b1';

export const aStandardService = (changes: Partial<Extract<PublicListing, { serviceType: 'standard' }>> = {}): PublicListing => ({
  id: '0190a000-0000-7000-8000-0000000000d1',
  serviceType: 'standard',
  title: 'AC cleaning',
  description: null,
  price: 150_000,
  duration: { kind: 'hours', hours: 1 },
  maxQuantity: 5,
  ...changes,
});

export const aQuoteService = (changes: Partial<Extract<PublicListing, { serviceType: 'quote' }>> = {}): PublicListing => ({
  id: '0190a000-0000-7000-8000-0000000000d2',
  serviceType: 'quote',
  title: 'New building AC setup',
  description: null,
  priceFrom: 5_000_000,
  minimumNoticeDays: 7,
  duration: { kind: 'full_day' },
  deposit: null,
  ...changes,
});

/** C02 provider profile, as the API sends it (no photos, no reviews yet). */
export const aProfile = (changes: Partial<PublicProviderProfile> = {}): PublicProviderProfile => ({
  id: PROVIDER,
  name: 'AC Teknik Jaya',
  details: 'AC specialists in Bekasi.',
  yearsExperience: 8,
  categoryId: AC,
  areaIds: [BEKASI],
  photos: { profile: null, gallery: [] },
  photoUrlsExpireAt: null,
  links: { website: null, instagram: null, facebook: null, googleMaps: null },
  services: [aStandardService()],
  warranties: [],
  rating: { average: null, count: 0 },
  distanceMeters: null,
  servesAddress: null,
  saved: false,
  ongoing: null,
  teamSize: 6,
  memberSince: '2022-03-07T02:00:00.000Z',
  timeZone: 'Asia/Jakarta',
  openToday: { opens: '08:00', closes: '17:00' },
  openNow: true,
  nextFreeSlot: null,
  acceptingBookings: true,
  cityAreaId: BEKASI,
  specialties: [],
  jobsDone: 0,
  onTimeRate: null,
  ...changes,
});

export const REVIEW_1 = '0190a000-0000-7000-8000-0000000000a1';
export const REVIEW_2 = '0190a000-0000-7000-8000-0000000000a2';

export const aReview = (changes: Partial<PublicReview> = {}): PublicReview => ({
  id: REVIEW_1,
  rating: 5,
  comment: 'Arrived on time and the AC is cold again.',
  authorName: 'Andi P.',
  serviceTitle: 'AC cleaning',
  postedAt: '2026-11-06T03:00:00.000Z',
  edited: false,
  reply: null,
  ...changes,
});

export const aReviewPage = (items: PublicReview[], changes: Partial<PublicReviewPage> = {}): PublicReviewPage => ({
  summary: { average: 4.9, count: items.length, breakdown: { 5: items.length, 4: 0, 3: 0, 2: 0, 1: 0 } },
  items,
  nextCursor: null,
  ...changes,
});
