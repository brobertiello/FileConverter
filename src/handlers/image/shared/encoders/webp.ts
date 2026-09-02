import type { ConvertOptions } from '../../../../core/types';
import { toImageData } from '../pixels';
import type { RgbaImage } from '../types';
import { bytesOf, effortOrDefault, qualityPercent } from './options';

export const DEFAULT_WEBP_QUALITY = 0.82;

const METHOD = { fast: 2, balanced: 4, slow: 6 } as const;

/** libwebp through @jsquash/webp. `lossless` switches to the lossless coder. */
export async function encodeWebp(
  image: RgbaImage,
  options: ConvertOptions
): Promise<Uint8Array<ArrayBuffer>> {
  const { encode } = await import('@jsquash/webp');
  const buffer = await encode(toImageData(image), {
    quality: qualityPercent(options.quality, DEFAULT_WEBP_QUALITY),
    lossless: options.lossless ? 1 : 0,
    method: METHOD[effortOrDefault(options.effort)],
    alpha_quality: 100,
  });
  return bytesOf(buffer);
}
