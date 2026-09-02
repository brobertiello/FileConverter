import type { RgbaImage } from './types';

/**
 * Bakes an EXIF orientation (1–8) into the pixels so the result displays upright with no tag.
 * Pure index maths rather than a canvas round-trip: exact for semi-transparent pixels and
 * identical in Node and in workers.
 */
export function applyOrientation(image: RgbaImage, orientation: number): RgbaImage {
  if (orientation <= 1 || orientation > 8) return image;

  const { width: w, height: h, data: src } = image;
  const swap = orientation >= 5;
  const outW = swap ? h : w;
  const outH = swap ? w : h;
  const out = new Uint8ClampedArray(src.length);

  // Destination (x, y) → source (sx, sy).
  const map: (x: number, y: number) => [number, number] =
    orientation === 2
      ? (x, y) => [w - 1 - x, y]
      : orientation === 3
        ? (x, y) => [w - 1 - x, h - 1 - y]
        : orientation === 4
          ? (x, y) => [x, h - 1 - y]
          : orientation === 5
            ? (x, y) => [y, x]
            : orientation === 6
              ? (x, y) => [y, h - 1 - x]
              : orientation === 7
                ? (x, y) => [w - 1 - y, h - 1 - x]
                : (x, y) => [w - 1 - y, x]; // 8

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const [sx, sy] = map(x, y);
      const s = (sy * w + sx) * 4;
      const d = (y * outW + x) * 4;
      out[d] = src[s]!;
      out[d + 1] = src[s + 1]!;
      out[d + 2] = src[s + 2]!;
      out[d + 3] = src[s + 3]!;
    }
  }
  return { data: out, width: outW, height: outH };
}
