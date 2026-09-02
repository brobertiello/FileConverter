import type { ConvertOptions } from '../../../../core/types';
import { padToSize } from '../pixels';
import { fitInSquare, resizeImage } from '../resize';
import type { RgbaImage } from '../types';
import { encodePng } from './png';

export const DEFAULT_ICO_SIZES = [16, 32, 48, 256];
export const ICO_SIZE_CHOICES = [16, 24, 32, 48, 64, 128, 256];

export function normaliseIcoSizes(sizes: number[] | undefined): number[] {
  const wanted = (sizes && sizes.length > 0 ? sizes : DEFAULT_ICO_SIZES)
    .map((s) => Math.round(s))
    .filter((s) => s >= 1 && s <= 256);
  return [...new Set(wanted)].sort((a, b) => a - b);
}

/** Assembles PNG-compressed entries into an ICO container. */
export function buildIco(
  entries: ReadonlyArray<{ size: number; png: Uint8Array }>
): Uint8Array<ArrayBuffer> {
  const headerBytes = 6 + entries.length * 16;
  let total = headerBytes;
  for (const e of entries) total += e.png.length;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint16(0, 0, true);
  view.setUint16(2, 1, true);
  view.setUint16(4, entries.length, true);
  let offset = headerBytes;
  entries.forEach((entry, i) => {
    const at = 6 + i * 16;
    out[at] = entry.size === 256 ? 0 : entry.size;
    out[at + 1] = entry.size === 256 ? 0 : entry.size;
    out[at + 2] = 0;
    out[at + 3] = 0;
    view.setUint16(at + 4, 1, true);
    view.setUint16(at + 6, 32, true);
    view.setUint32(at + 8, entry.png.length, true);
    view.setUint32(at + 12, offset, true);
    out.set(entry.png, offset);
    offset += entry.png.length;
  });
  return out;
}

/** Multi-size ICO: each entry is the image fitted into a transparent square and PNG-encoded. */
export async function encodeIco(
  image: RgbaImage,
  options: ConvertOptions
): Promise<Uint8Array<ArrayBuffer>> {
  const entries: Array<{ size: number; png: Uint8Array }> = [];
  for (const size of normaliseIcoSizes(options.icoSizes)) {
    const fitted = fitInSquare(image.width, image.height, size);
    const resized = await resizeImage(image, fitted.width, fitted.height);
    const square = padToSize(resized, size, size);
    entries.push({ size, png: await encodePng(square, { effort: 'fast' }) });
  }
  return buildIco(entries);
}
