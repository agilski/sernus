import { describe, expect, it } from 'vitest';
import {
  AddBankAccountRequest,
  AddClosedDateRequest,
  BANKS,
  BusinessBasicsRequest,
  LocationRequest,
  OnlineLinksRequest,
  PhotosRequest,
  ProviderBusiness,
  SETUP_STEPS,
  SetupChecklist,
  WorkingHoursRequest,
} from './providers.js';

const id = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('Setup checklist', () => {
  it('has the 9 steps in order; 1 to 5 are required', () => {
    expect(SETUP_STEPS.map((s) => [s.key, s.required])).toEqual([
      ['business_basics', true],
      ['location', true],
      ['services', true],
      ['payment', true],
      ['owner_id', true],
      ['photos', false],
      ['working_hours', false],
      ['online_links', false],
      ['team', false],
    ]);
  });

  it('parses a checklist', () => {
    const checklist = {
      steps: SETUP_STEPS.map((s) => ({ ...s, done: false })),
      requiredLeft: 5,
      canSubmit: false,
      review: null,
    };
    expect(SetupChecklist.parse(checklist)).toEqual(checklist);
  });
});

describe('ProviderBusiness', () => {
  it('starts as a nameless draft', () => {
    const draft = { id, name: null, status: 'draft', categoryId: null, role: 'owner', suspension: null };
    expect(ProviderBusiness.parse(draft)).toEqual(draft);
  });

  it('carries the suspension for its banner; the reason is null for an operator', () => {
    const at = '2027-01-05T03:00:00.000Z';
    const base = { id, name: 'AC Jaya', status: 'suspended', categoryId: id };
    expect(ProviderBusiness.parse({ ...base, role: 'owner', suspension: { reason: 'Repeated no-shows', at } }).suspension).toEqual({ reason: 'Repeated no-shows', at });
    expect(ProviderBusiness.parse({ ...base, role: 'operator', suspension: { reason: null, at } }).suspension).toEqual({ reason: null, at });
    expect(ProviderBusiness.safeParse({ ...base, role: 'owner' }).success).toBe(false);
  });
});

describe('Business basics', () => {
  it('trims the name and allows empty details and experience', () => {
    expect(BusinessBasicsRequest.parse({ name: '  AC Teknik Jaya ', categoryId: id })).toEqual({
      name: 'AC Teknik Jaya',
      details: null,
      yearsExperience: null,
      categoryId: id,
      suggestedCategory: null,
      specialties: [],
    });
  });

  it('trims specialties and allows up to 6 distinct ones of up to 30 characters', () => {
    const base = { name: 'AC Jaya', categoryId: id };
    expect(BusinessBasicsRequest.parse({ ...base, specialties: [' AC servicing ', 'Install'] }).specialties).toEqual(['AC servicing', 'Install']);
    expect(BusinessBasicsRequest.safeParse({ ...base, specialties: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }).success).toBe(false);
    expect(BusinessBasicsRequest.safeParse({ ...base, specialties: ['x'.repeat(31)] }).success).toBe(false);
    expect(BusinessBasicsRequest.safeParse({ ...base, specialties: ['  '] }).success).toBe(false);
    expect(BusinessBasicsRequest.safeParse({ ...base, specialties: ['Install', 'install'] }).success).toBe(false);
  });

  it('refuses a one-letter name, details over 500 characters and impossible experience', () => {
    expect(BusinessBasicsRequest.safeParse({ name: 'A', categoryId: id }).success).toBe(false);
    expect(BusinessBasicsRequest.safeParse({ name: 'AC Jaya', categoryId: id, details: 'x'.repeat(501) }).success).toBe(false);
    expect(BusinessBasicsRequest.safeParse({ name: 'AC Jaya', categoryId: id, yearsExperience: 100 }).success).toBe(false);
    expect(BusinessBasicsRequest.safeParse({ name: 'AC Jaya', categoryId: id, yearsExperience: 2.5 }).success).toBe(false);
  });
});

describe('Location', () => {
  const base = { address: 'Jl. Ahmad Yani No. 1, Bekasi', lat: -6.2383, lng: 106.9756, areaIds: [id] };

  it('takes a point in Indonesia and at least one area', () => {
    expect(LocationRequest.parse(base)).toEqual(base);
    expect(LocationRequest.safeParse({ ...base, areaIds: [] }).success).toBe(false);
  });

  it('refuses a point outside Indonesia and repeated areas', () => {
    expect(LocationRequest.safeParse({ ...base, lat: 51.5, lng: -0.12 }).success).toBe(false);
    expect(LocationRequest.safeParse({ ...base, areaIds: [id, id] }).success).toBe(false);
  });
});

describe('Bank accounts', () => {
  it('takes a listed bank and a 10 to 16 digit number', () => {
    expect(BANKS).toContain('bca');
    const body = { bank: 'bca', accountNumber: '1234567890', accountHolder: ' PT AC Teknik Jaya ' };
    expect(AddBankAccountRequest.parse(body)).toEqual({ ...body, accountHolder: 'PT AC Teknik Jaya' });
  });

  it('refuses short numbers, letters and unknown banks', () => {
    const body = { bank: 'bca', accountNumber: '1234567890', accountHolder: 'Budi' };
    expect(AddBankAccountRequest.safeParse({ ...body, accountNumber: '12345' }).success).toBe(false);
    expect(AddBankAccountRequest.safeParse({ ...body, accountNumber: '12345678ab' }).success).toBe(false);
    expect(AddBankAccountRequest.safeParse({ ...body, bank: 'monzo' }).success).toBe(false);
  });
});

describe('Photos', () => {
  it('allows up to 24 gallery photos, each once', () => {
    const other = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';
    expect(PhotosRequest.parse({ profileMediaId: id, galleryMediaIds: [other] })).toEqual({ profileMediaId: id, galleryMediaIds: [other] });
    expect(PhotosRequest.safeParse({ profileMediaId: null, galleryMediaIds: [id, id] }).success).toBe(false);
    expect(PhotosRequest.safeParse({ profileMediaId: id, galleryMediaIds: [id] }).success).toBe(false);
    expect(PhotosRequest.safeParse({ profileMediaId: null, galleryMediaIds: Array.from({ length: 25 }, (_, i) => `0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a${String(i).padStart(2, '0')}`) }).success).toBe(false);
  });
});

describe('Working hours', () => {
  it('takes open days with times on the hour or half hour, opening before closing', () => {
    const days = [{ weekday: 1, opens: '08:00', closes: '17:30' }];
    expect(WorkingHoursRequest.parse({ days })).toEqual({ days });
    expect(WorkingHoursRequest.safeParse({ days: [{ weekday: 1, opens: '08:15', closes: '17:00' }] }).success).toBe(false);
    expect(WorkingHoursRequest.safeParse({ days: [{ weekday: 1, opens: '17:00', closes: '08:00' }] }).success).toBe(false);
    expect(WorkingHoursRequest.safeParse({ days: [{ weekday: 8, opens: '08:00', closes: '17:00' }] }).success).toBe(false);
  });

  it('needs at least one open day, each weekday once', () => {
    expect(WorkingHoursRequest.safeParse({ days: [] }).success).toBe(false);
    const mon = { weekday: 1, opens: '08:00', closes: '17:00' };
    expect(WorkingHoursRequest.safeParse({ days: [mon, mon] }).success).toBe(false);
  });

  it('a closed date is a calendar date with an optional short reason', () => {
    expect(AddClosedDateRequest.parse({ date: '2027-01-01' })).toEqual({ date: '2027-01-01', reason: null });
    expect(AddClosedDateRequest.safeParse({ date: '2027-02-30' }).success).toBe(false);
    expect(AddClosedDateRequest.safeParse({ date: '2027-01-01', reason: 'x'.repeat(101) }).success).toBe(false);
  });
});

describe('Online links', () => {
  it('normalises each link and keeps whether it is shown', () => {
    const links = OnlineLinksRequest.parse({
      website: { value: 'https://acteknikjaya.id', on: true },
      instagram: { value: '@acteknikjaya', on: true },
      facebook: { value: 'facebook.com/acteknikjaya', on: false },
      googleMaps: { value: 'https://maps.app.goo.gl/abc123', on: true },
    });
    expect(links).toEqual({
      website: { value: 'https://acteknikjaya.id', on: true },
      instagram: { value: 'acteknikjaya', on: true },
      facebook: { value: 'https://www.facebook.com/acteknikjaya', on: false },
      googleMaps: { value: 'https://maps.app.goo.gl/abc123', on: true },
    });
  });

  it('refuses a website without https, a Google Maps link to another site, and a bad handle', () => {
    expect(OnlineLinksRequest.safeParse({ website: { value: 'http://a.id', on: true } }).success).toBe(false);
    expect(OnlineLinksRequest.safeParse({ googleMaps: { value: 'https://evil.example/maps', on: true } }).success).toBe(false);
    expect(OnlineLinksRequest.safeParse({ instagram: { value: 'bad handle!', on: true } }).success).toBe(false);
    expect(OnlineLinksRequest.safeParse({ facebook: { value: 'https://evil.example/facebook.com', on: true } }).success).toBe(false);
  });

  it('leaves links out as null', () => {
    expect(OnlineLinksRequest.parse({})).toEqual({ website: null, instagram: null, facebook: null, googleMaps: null });
  });
});

describe('Online links (hosts)', () => {
  it('reads the host, not a look-alike in the user part or path', () => {
    expect(OnlineLinksRequest.safeParse({ googleMaps: { value: 'https://www.google.com@evil.example/maps', on: true } }).success).toBe(false);
    expect(OnlineLinksRequest.safeParse({ googleMaps: { value: 'https://www.google.com/maps/place/Bekasi', on: true } }).success).toBe(true);
    expect(OnlineLinksRequest.safeParse({ googleMaps: { value: 'https://www.google.com/search?q=maps', on: true } }).success).toBe(false);
    expect(OnlineLinksRequest.safeParse({ facebook: { value: 'https://facebook.com.evil.example/x', on: true } }).success).toBe(false);
    expect(OnlineLinksRequest.safeParse({ facebook: { value: 'https://www.facebook.com@evil.example/x', on: true } }).success).toBe(false);
  });
});
