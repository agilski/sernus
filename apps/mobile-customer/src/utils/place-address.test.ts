import { placeAddress } from './place-address';

describe('placeAddress', () => {
  it('uses the full address the phone gives', () => {
    expect(placeAddress({ formattedAddress: 'Jl. Kemang Raya No. 8, Bangka, Jakarta Selatan, 12730' })).toBe('Jl. Kemang Raya No. 8, Bangka, Jakarta Selatan, 12730');
  });

  it('builds one from the parts otherwise, skipping blanks and repeats', () => {
    expect(placeAddress({ street: 'Jl. Melati', streetNumber: '5', district: 'Bekasi Selatan', city: 'Bekasi', subregion: 'Bekasi', postalCode: '17141' })).toBe(
      'Jl. Melati 5, Bekasi Selatan, Bekasi, 17141',
    );
  });

  it('is empty when the phone knows nothing', () => {
    expect(placeAddress(undefined)).toBe('');
    expect(placeAddress({ street: null, city: '' })).toBe('');
  });
});
