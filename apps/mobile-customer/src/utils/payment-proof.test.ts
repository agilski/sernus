import { accountGroups, proofFileOf, proofSize } from './payment-proof';

describe('proofFileOf: PNG, JPG or PDF, up to 10 MB', () => {
  const asset = { uri: 'file:///a.jpg', name: 'a.jpg', mimeType: 'image/jpeg', size: 1_000 };
  it('takes a JPG, PNG or PDF', () => {
    expect(proofFileOf(asset)).toEqual({ uri: 'file:///a.jpg', name: 'a.jpg', mimeType: 'image/jpeg', fileSize: 1_000 });
    expect(proofFileOf({ ...asset, name: 'r.pdf', mimeType: 'application/pdf' })).toMatchObject({ mimeType: 'application/pdf' });
    expect(proofFileOf({ ...asset, name: 'r.png', mimeType: 'image/png' })).toMatchObject({ mimeType: 'image/png' });
  });
  it('goes by the extension when the picker gives no type', () => {
    expect(proofFileOf({ ...asset, name: 'R.PDF', mimeType: null })).toMatchObject({ mimeType: 'application/pdf' });
    expect(proofFileOf({ ...asset, name: 'noext', mimeType: null })).toBe('wrongType');
  });
  it('refuses other kinds and files over 10 MB (exactly 10 MB is fine)', () => {
    expect(proofFileOf({ ...asset, name: 'p.heic', mimeType: 'image/heic' })).toBe('wrongType');
    expect(proofFileOf({ ...asset, size: 10 * 1024 * 1024 })).toMatchObject({ fileSize: 10 * 1024 * 1024 });
    expect(proofFileOf({ ...asset, size: 10 * 1024 * 1024 + 1 })).toBe('tooBig');
  });
});

it('proofSize: MB with one decimal', () => {
  expect(proofSize(1_150_000)).toBe('1.1');
  expect(proofSize(10 * 1024 * 1024)).toBe('10.0');
});

it('accountGroups: groups of four', () => {
  expect(accountGroups('8801234567')).toBe('8801 2345 67');
  expect(accountGroups('1234 5678')).toBe('1234 5678');
});
