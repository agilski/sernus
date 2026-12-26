import type { SavedAddress } from '@sernus/contracts';

/** A saved address for screen tests; pass what a test changes. */
export const anAddress = (changes: Partial<SavedAddress> = {}): SavedAddress => ({
  id: '0190a000-0000-7000-8000-0000000000a1',
  label: 'Home',
  address: 'Jl. Melati No. 5, Bekasi Selatan, Bekasi',
  lat: -6.2383,
  lng: 106.9756,
  note: null,
  isDefault: true,
  ...changes,
});
