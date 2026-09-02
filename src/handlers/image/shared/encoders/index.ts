import { ConversionError } from '../../../../core/errors';
import { labelForMime } from '../../../../core/formats';
import type { ConvertOptions, MimeType } from '../../../../core/types';
import type { RgbaImage } from '../types';
import { encodeAvif } from './avif';
import { encodeBmp } from './bmp';
import { encodeGif } from './gif';
import { encodeIco } from './ico';
import { encodeJpeg } from './jpeg';
import { encodePng } from './png';
import { encodeWebp } from './webp';

/** Outputs that cannot store any transparency: the pipeline flattens onto a background first. */
export const NO_ALPHA_OUTPUTS: ReadonlySet<string> = new Set(['image/jpeg', 'image/bmp']);
/** Outputs with 1-bit transparency only. */
export const ONE_BIT_ALPHA_OUTPUTS: ReadonlySet<string> = new Set(['image/gif']);
/** Outputs with a meaningful quality setting. */
export const LOSSY_OUTPUTS: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/webp',
  'image/avif',
]);

export const IMAGE_OUTPUTS: readonly MimeType[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/bmp',
  'image/x-icon',
];

/** Encodes RGBA pixels into the target container. Codec modules load lazily per format. */
export async function encodeImage(
  image: RgbaImage,
  mime: MimeType,
  options: ConvertOptions
): Promise<Uint8Array<ArrayBuffer>> {
  switch (mime) {
    case 'image/jpeg':
      return encodeJpeg(image, options);
    case 'image/png':
      return encodePng(image, options);
    case 'image/webp':
      return encodeWebp(image, options);
    case 'image/avif':
      return encodeAvif(image, options);
    case 'image/gif':
      return encodeGif(image);
    case 'image/bmp':
      return encodeBmp(image);
    case 'image/x-icon':
      return encodeIco(image, options);
    default:
      throw new ConversionError('no-handler', `No encoder for ${labelForMime(mime)}.`);
  }
}
