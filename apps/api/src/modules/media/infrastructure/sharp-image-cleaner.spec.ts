import sharp from 'sharp';
import { UnreadableImageError } from '../application/ports/image-cleaner.port.js';
import { SharpImageCleaner } from './sharp-image-cleaner.js';

/** A phone-like photo: 3000×2000 JPEG, stored sideways (EXIF orientation 6) with GPS and camera fields. */
const phonePhoto = () =>
  sharp({ create: { width: 3000, height: 2000, channels: 3, background: { r: 102, g: 103, b: 170 } } })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .withExif({
      IFD0: { Make: 'PhoneMaker', Model: 'Phone 12', Copyright: 'Siti' },
      IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '6/1 14/1 18/1', GPSLongitudeRef: 'E', GPSLongitude: '106/1 59/1 0/1' },
    })
    .toBuffer();

describe('SharpImageCleaner', () => {
  const cleaner = new SharpImageCleaner();

  it('fixture really carries GPS and orientation (so the next test means something)', async () => {
    const meta = await sharp(await phonePhoto()).metadata();
    expect(meta.exif).toBeDefined();
    expect(meta.orientation).toBe(6);
  });

  it('returns an upright WebP within 2048 px with no metadata at all', async () => {
    const { full } = await cleaner.clean(await phonePhoto());
    const meta = await sharp(full).metadata();
    expect(meta.format).toBe('webp');
    // Turned upright from orientation 6: portrait, longest side 2048.
    expect([meta.width, meta.height]).toEqual([1365, 2048]);
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    const text = Buffer.from(full).toString('latin1');
    expect(text).not.toContain('PhoneMaker');
    expect(text).not.toContain('Siti');
  });

  it('makes a 400 px WebP thumbnail', async () => {
    const { thumb } = await cleaner.clean(await phonePhoto());
    const meta = await sharp(thumb).metadata();
    expect(meta.format).toBe('webp');
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(400);
    expect(meta.exif).toBeUndefined();
  });

  it('never enlarges a small photo', async () => {
    const small = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#9CC9C6' } }).png().toBuffer();
    const { full } = await cleaner.clean(small);
    expect((await sharp(full).metadata()).width).toBe(300);
  });

  it.each([
    ['bytes that are not an image', new TextEncoder().encode('<!doctype html><script>alert(1)</script>')],
    ['a truncated PNG', Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0])],
  ])('throws UnreadableImageError for %s', async (_, bytes) => {
    await expect(cleaner.clean(bytes)).rejects.toBeInstanceOf(UnreadableImageError);
  });

  it('refuses an image too large to decode safely (decompression bomb)', async () => {
    const huge = await sharp({ create: { width: 12_000, height: 10_000, channels: 3, background: '#000' } }).png({ compressionLevel: 9 }).toBuffer();
    await expect(cleaner.clean(huge)).rejects.toBeInstanceOf(UnreadableImageError);
  });
});
