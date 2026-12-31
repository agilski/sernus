import { describe, expect, it } from 'vitest';
import {
  PROVIDER_PAGE_SIZE,
  ProviderCard,
  ProviderSearchQuery,
  ProviderSuggestions,
  PublicProviderProfile,
  SavedProvidersQuery,
  SuggestionsQuery,
} from './discovery.js';

const id = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const other = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';

describe('Provider search query', () => {
  it('defaults to the first page with no filters', () => {
    expect(ProviderSearchQuery.parse({})).toEqual({ page: 1, areaIds: [] });
  });

  it('takes cities as a comma list, each once', () => {
    expect(ProviderSearchQuery.parse({ areaIds: `${id},${other},${id}` }).areaIds).toEqual([id, other]);
    expect(ProviderSearchQuery.safeParse({ areaIds: 'bekasi' }).success).toBe(false);
  });

  it('takes the rating and price sorts, and a distance in whole km up to 100', () => {
    expect(ProviderSearchQuery.parse({ sort: 'rating', maxKm: '10' })).toMatchObject({ sort: 'rating', maxKm: 10 });
    expect(ProviderSearchQuery.parse({ sort: 'price' }).sort).toBe('price');
    for (const maxKm of ['0', '101', '2.5', 'far']) expect(ProviderSearchQuery.safeParse({ maxKm }).success).toBe(false);
  });

  it('trims the search text; blank means no search', () => {
    expect(ProviderSearchQuery.parse({ q: '  ac cleaning ' }).q).toBe('ac cleaning');
    expect(ProviderSearchQuery.parse({ q: '   ' }).q).toBeUndefined();
    expect(ProviderSearchQuery.safeParse({ q: 'x'.repeat(81) }).success).toBe(false);
  });

  it('reads the page from the query string', () => {
    expect(ProviderSearchQuery.parse({ page: '3' }).page).toBe(3);
    expect(ProviderSearchQuery.safeParse({ page: '0' }).success).toBe(false);
    expect(ProviderSearchQuery.parse({ page: '50' }).page).toBe(50);
    expect(ProviderSearchQuery.safeParse({ page: '51' }).success).toBe(false);
  });

  it('takes When as today, tomorrow, weekend or a date, with a time of day and a sort', () => {
    for (const when of ['today', 'tomorrow', 'weekend', '2026-12-20']) expect(ProviderSearchQuery.parse({ when }).when).toBe(when);
    for (const when of ['soon', '2026-13-01', '20-12-2026']) expect(ProviderSearchQuery.safeParse({ when }).success).toBe(false);
    expect(ProviderSearchQuery.parse({ timeOfDay: 'evening', sort: 'earliest' })).toMatchObject({ timeOfDay: 'evening', sort: 'earliest' });
    expect(ProviderSearchQuery.safeParse({ timeOfDay: 'night' }).success).toBe(false);
    expect(ProviderSearchQuery.safeParse({ sort: 'cheapest' }).success).toBe(false);
  });

  it('takes a category and a saved address by id', () => {
    expect(ProviderSearchQuery.parse({ categoryId: id, addressId: other })).toMatchObject({ categoryId: id, addressId: other });
    expect(ProviderSearchQuery.safeParse({ addressId: 'home' }).success).toBe(false);
  });

  it('rejects fields it does not know', () => {
    expect(ProviderSearchQuery.safeParse({ radius: 5 }).success).toBe(false);
  });

  it('pages 20 providers at a time', () => {
    expect(PROVIDER_PAGE_SIZE).toBe(20);
  });
});

describe('Saved providers query', () => {
  it('takes only an optional address', () => {
    expect(SavedProvidersQuery.parse({ addressId: id })).toEqual({ addressId: id });
    expect(SavedProvidersQuery.safeParse({ q: 'x' }).success).toBe(false);
  });
});

describe('Suggestions query', () => {
  it('needs some text after trimming', () => {
    expect(SuggestionsQuery.parse({ q: ' ac ' })).toEqual({ q: 'ac' });
    expect(SuggestionsQuery.safeParse({ q: '  ' }).success).toBe(false);
  });
});

const photo = { id, url: 'https://files.example/full.webp', thumbnailUrl: 'https://files.example/thumb.webp' };

describe('Provider card and profile', () => {
  it('parses a card with no distance (no address picked)', () => {
    const card = {
      id,
      name: 'AC Teknik Jaya',
      categoryId: other,
      areaIds: [other],
      leadPhoto: photo,
      profilePhoto: null,
      photoUrlsExpireAt: '2026-12-11T10:00:00.000Z',
      serviceTypes: ['standard'],
      fromPrice: 150_000,
      distanceMeters: null,
      timeZone: 'Asia/Jakarta',
      rating: { average: null, count: 0 },
      saved: false,
      available: true,
      nextFreeSlot: '2026-12-11T05:00:00.000Z',
      freeInWindow: { count: 3, first: '2026-12-11T05:00:00.000Z' },
    };
    expect(ProviderCard.parse(card)).toEqual(card);
  });

  it('parses a profile with only public services and links', () => {
    const profile = {
      id,
      name: 'AC Teknik Jaya',
      details: null,
      yearsExperience: 5,
      categoryId: other,
      areaIds: [other],
      photos: { profile: null, gallery: [photo] },
      photoUrlsExpireAt: '2026-12-11T10:00:00.000Z',
      links: { website: 'https://acjaya.id', instagram: null, facebook: null, googleMaps: null },
      services: [
        { id, serviceType: 'standard', title: 'AC cleaning', description: null, price: 150_000, duration: { kind: 'hours', hours: 1 }, maxQuantity: 5 },
      ],
      warranties: [{ id, title: '90-day installation warranty', covered: 'Leaks from the install', length: { value: 90, unit: 'days' }, services: [{ id, title: 'AC cleaning' }] }],
      rating: { average: null, count: 0 },
      distanceMeters: 1200,
      servesAddress: false,
      saved: true,
      timeZone: 'Asia/Jakarta',
      openToday: { opens: '08:00', closes: '17:00' },
      openNow: true,
      nextFreeSlot: null,
      ongoing: null,
      teamSize: 6,
      memberSince: '2022-03-01T03:00:00.000Z',
      acceptingBookings: true,
      cityAreaId: other,
      specialties: ['AC servicing', 'Install'],
      jobsDone: 340,
      onTimeRate: 98,
    };
    expect(PublicProviderProfile.parse(profile)).toEqual(profile);
    expect(PublicProviderProfile.parse({ ...profile, cityAreaId: null, jobsDone: 0, onTimeRate: null })).toMatchObject({ cityAreaId: null, onTimeRate: null });
    expect(PublicProviderProfile.safeParse({ ...profile, onTimeRate: 101 }).success).toBe(false);
    expect(PublicProviderProfile.safeParse({ ...profile, jobsDone: -1 }).success).toBe(false);
    const ongoing = { bookingId: id, type: 'quote', serviceTitle: 'New building AC setup', status: 'quote_requested', scheduledAt: '2026-12-20T01:00:00.000Z', allDay: true };
    expect(PublicProviderProfile.parse({ ...profile, ongoing }).ongoing).toEqual(ongoing);
    expect(PublicProviderProfile.safeParse({ ...profile, ongoing: { ...ongoing, status: 'completed' } }).success).toBe(false);
    expect(PublicProviderProfile.safeParse({ ...profile, acceptingBookings: undefined }).success).toBe(false);
  });

  it('parses suggestions', () => {
    const s = { categoryIds: [id], services: ['AC cleaning'], providers: [{ id, name: 'AC Teknik Jaya' }] };
    expect(ProviderSuggestions.parse(s)).toEqual(s);
  });
});
