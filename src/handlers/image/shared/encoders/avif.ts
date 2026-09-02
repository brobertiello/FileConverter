import type { ConvertOptions } from '../../../../core/types';
import { toImageData } from '../pixels';
import type { RgbaImage } from '../types';
import { bytesOf, effortOrDefault, qualityPercent } from './options';

/** AVIF quality is on its own scale; 65 lands near visually-lossless for photos at a fraction of JPEG's size. */
export const DEFAULT_AVIF_QUALITY = 0.65;

const SPEED = { fast: 8, balanced: 6, slow: 4 } as const;

/** libaom through @jsquash/avif. Slow by nature: the pipeline reports an indeterminate phase. */
export async function encodeAvif(
  image: RgbaImage,
  options: ConvertOptions
): Promise<Uint8Array<ArrayBuffer>> {
  const { encode } = await import('@jsquash/avif');
  const buffer = await encode(toImageData(image), {
    quality: qualityPercent(options.quality, DEFAULT_AVIF_QUALITY),
    speed: SPEED[effortOrDefault(options.effort)],
    lossless: options.lossless === true,
  });
  return bytesOf(buffer);
}
