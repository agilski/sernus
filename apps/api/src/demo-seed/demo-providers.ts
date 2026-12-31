import type { AddBankAccountRequest, ListingRequest } from '@sernus/contracts';
import type { DemoProviderKey } from './seed-input.js';

/** Red, green, blue (0–255) for the generated sample photos. */
export type Rgb = { r: number; g: number; b: number };

export interface DemoProvider {
  key: DemoProviderKey;
  /** The catalog category's slug (seeded by migration). */
  category: string;
  ownerName: string;
  name: string;
  details: string;
  yearsExperience: number;
  specialties: string[];
  address: string;
  lat: number;
  lng: number;
  /** ISO weekdays (1 = Monday) with the same hours each day. */
  openDays: number[];
  opens: string;
  closes: string;
  bank: Omit<AddBankAccountRequest, 'accountHolder'>;
  services: ListingRequest[];
  /** Background and accent of the generated photos. */
  palette: { background: Rgb; accent: Rgb };
}

const SAMPLE = 'Sample provider for testing Sernus on staging.';

/**
 * The two sample providers on staging (owner decided: AC and Massage, so both work words show).
 * Names and people are made up; both pins are inside Kota Bekasi, the launch area.
 */
export const DEMO_PROVIDERS: readonly DemoProvider[] = [
  {
    key: 'ac',
    category: 'ac',
    ownerName: 'Andi Wijaya',
    name: 'Angin Segar AC (Demo)',
    details: `AC cleaning, freon refills and installs around Bekasi. ${SAMPLE}`,
    yearsExperience: 6,
    specialties: ['AC cleaning', 'Freon refill', 'Installation'],
    address: 'Jl. Ahmad Yani No. 10, Bekasi Selatan, Kota Bekasi',
    lat: -6.2383,
    lng: 106.9756,
    openDays: [1, 2, 3, 4, 5, 6],
    opens: '08:00',
    closes: '17:00',
    bank: { bank: 'bca', accountNumber: '1234500001' },
    services: [
      { serviceType: 'standard', title: 'AC cleaning', description: 'Indoor and outdoor unit, per AC unit.', price: 85_000, duration: { kind: 'hours', hours: 1 }, maxQuantity: 5 },
      { serviceType: 'standard', title: 'Freon refill', description: 'R32 or R410A top-up, per AC unit.', price: 175_000, duration: { kind: 'hours', hours: 1 }, maxQuantity: 5 },
      {
        serviceType: 'quote',
        title: 'New AC installation',
        description: 'Piping, bracket and first run. Priced after a short brief.',
        priceFrom: 350_000,
        minimumNoticeDays: 1,
        duration: { kind: 'full_day' },
        deposit: { percent: 30, refundTerms: 'Full refund if cancelled 2 days before the first date.' },
      },
    ],
    palette: { background: { r: 102, g: 103, b: 170 }, accent: { r: 156, g: 201, b: 198 } },
  },
  {
    key: 'massage',
    category: 'massage',
    ownerName: 'Sari Putri',
    name: 'Rileks Massage (Demo)',
    details: `Home massage and reflexology by certified therapists. ${SAMPLE}`,
    yearsExperience: 4,
    specialties: ['Traditional massage', 'Reflexology'],
    address: 'Jl. Boulevard Ahmad Yani, Summarecon Bekasi, Kota Bekasi',
    lat: -6.2253,
    lng: 107.001,
    openDays: [1, 2, 3, 4, 5, 6, 7],
    opens: '10:00',
    closes: '21:00',
    bank: { bank: 'mandiri', accountNumber: '1234500002' },
    services: [
      { serviceType: 'standard', title: 'Full body massage', description: '60 minutes, traditional oil massage.', price: 150_000, duration: { kind: 'hours', hours: 1 }, maxQuantity: 1 },
      { serviceType: 'standard', title: 'Reflexology', description: '60 minutes, feet and lower legs.', price: 120_000, duration: { kind: 'hours', hours: 1 }, maxQuantity: 1 },
    ],
    palette: { background: { r: 156, g: 201, b: 198 }, accent: { r: 102, g: 103, b: 170 } },
  },
];
