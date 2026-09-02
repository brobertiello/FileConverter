import type { ConvertOptions } from '../../../../core/types';
import { toImageData } from '../pixels';
import type { RgbaImage } from '../types';
import { bytesOf, effortOrDefault } from './options';

/** oxipng level per effort. 0 skips optimisation entirely. */
const OXIPNG_LEVEL = { fast: 0, balanced: 2, slow: 4 } as const;

/**
 * Lossless PNG: encode with @jsquash/png, then squeeze with oxipng. The single-threaded oxipng
 * build is imported directly; the package's auto-selecting wrapper would spin up a thread pool
 * inside our worker, which is more memory than the gain is worth for typical images.
 */
export async function encodePng(
  image: RgbaImage,
  options: ConvertOptions
): Promise<Uint8Array<ArrayBuffer>> {
  const { encode } = await import('@jsquash/png');
  const raw = bytesOf(await encode(toImageData(image)));
  const level = OXIPNG_LEVEL[effortOrDefault(options.effort)];
  if (level === 0) return raw;
  try {
    const oxipng = await import('@jsquash/oxipng/codec/pkg/squoosh_oxipng.js');
    await oxipng.default();
    return bytesOf(oxipng.optimise(raw, level, false, false));
  } catch {
    return raw; // optimisation is a bonus, never a blocker
  }
}
