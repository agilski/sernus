import type { Area, Category, ProviderCard, ProviderSearchResult } from '@sernus/contracts';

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
  coverPhoto: null,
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
