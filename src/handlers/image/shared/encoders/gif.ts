import { hasAlpha } from '../pixels';
import type { RgbaImage } from '../types';
import { bytesOf } from './options';

/**
 * Static GIF through gifenc: 256-colour quantisation with 1-bit transparency. Callers pass an
 * image whose alpha is already binary (see `binarizeAlpha`), so the palette can reserve one
 * fully transparent entry.
 */
export async function encodeGif(image: RgbaImage): Promise<Uint8Array<ArrayBuffer>> {
  const { GIFEncoder, applyPalette, quantize } = await import('gifenc');
  const transparent = hasAlpha(image);
  const format = transparent ? 'rgba4444' : 'rgb565';
  const palette = quantize(
    image.data,
    256,
    transparent ? { format, oneBitAlpha: true } : { format }
  );
  const index = applyPalette(image.data, palette, format);
  const transparentIndex = transparent ? palette.findIndex((color) => color[3] === 0) : -1;
  const gif = GIFEncoder();
  gif.writeFrame(index, image.width, image.height, {
    palette,
    transparent: transparentIndex >= 0,
    transparentIndex: Math.max(0, transparentIndex),
  });
  gif.finish();
  return bytesOf(gif.bytes());
}
