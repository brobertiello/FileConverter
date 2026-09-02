import type { ConvertOptions } from '../../../../core/types';
import { toImageData } from '../pixels';
import type { RgbaImage } from '../types';
import { bytesOf, effortOrDefault, qualityPercent } from './options';

export const DEFAULT_JPEG_QUALITY = 0.85;

/** MozJPEG through @jsquash/jpeg: progressive, optimised Huffman tables, trellis when asked. */
export async function encodeJpeg(
  image: RgbaImage,
  options: ConvertOptions
): Promise<Uint8Array<ArrayBuffer>> {
  const { encode } = await import('@jsquash/jpeg');
  const slow = effortOrDefault(options.effort) === 'slow';
  const buffer = await encode(toImageData(image), {
    quality: qualityPercent(options.quality, DEFAULT_JPEG_QUALITY),
    progressive: true,
    optimize_coding: true,
    trellis_multipass: slow,
    trellis_opt_zero: slow,
    trellis_opt_table: slow,
  });
  return bytesOf(buffer);
}
