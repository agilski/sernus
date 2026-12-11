import { Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { UnreadableImageError, type ImageCleaner } from '../application/ports/image-cleaner.port.js';

const FULL_PX = 2048;
const THUMB_PX = 400;
/**
 * 100 megapixels: any phone camera's normal mode (a 200 MP "full resolution" shot is refused).
 * Bigger inputs are refused before decoding, so a small file can't expand into gigabytes of memory.
 */
const MAX_INPUT_PIXELS = 100_000_000;

/**
 * libvips through sharp. Output never keeps metadata (sharp drops EXIF, XMP, IPTC and ICC unless
 * asked to keep them), so GPS, device and owner fields are gone; `rotate()` first applies the EXIF
 * orientation so the photo stays upright without it.
 */
@Injectable()
export class SharpImageCleaner implements ImageCleaner {
  async clean(original: Uint8Array): Promise<{ full: Uint8Array; thumb: Uint8Array }> {
    try {
      const input = sharp(Buffer.from(original), { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' }).rotate();
      const [full, thumb] = await Promise.all([
        input.clone().resize(FULL_PX, FULL_PX, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer(),
        input.clone().resize(THUMB_PX, THUMB_PX, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer(),
      ]);
      return { full: new Uint8Array(full), thumb: new Uint8Array(thumb) };
    } catch (error) {
      throw new UnreadableImageError(error);
    }
  }
}
