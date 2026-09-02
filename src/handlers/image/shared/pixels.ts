import type { RgbaImage } from './types';

export function makeImage(
  width: number,
  height: number,
  data?: Uint8ClampedArray<ArrayBuffer>
): RgbaImage {
  const expected = width * height * 4;
  if (data && data.length !== expected) {
    throw new Error(`Pixel buffer is ${data.length} bytes, expected ${expected}`);
  }
  return { data: data ?? new Uint8ClampedArray(expected), width, height };
}

/** Browser-only: wrap as a real `ImageData` for APIs that insist on the class. */
export function toImageData(image: RgbaImage): ImageData {
  return new ImageData(image.data, image.width, image.height);
}

/** The inverse: accept whatever a decoder returned as long as it is 8-bit RGBA. */
export function fromImageData(image: {
  data: ArrayBufferView;
  width: number;
  height: number;
}): RgbaImage {
  const { data } = image;
  if (data instanceof Uint8ClampedArray && data.buffer instanceof ArrayBuffer) {
    return {
      data: data as Uint8ClampedArray<ArrayBuffer>,
      width: image.width,
      height: image.height,
    };
  }
  const copy = new Uint8ClampedArray(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  return { data: copy, width: image.width, height: image.height };
}

export function hasAlpha(image: RgbaImage): boolean {
  const { data } = image;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) return true;
  }
  return false;
}

/** Parses `#rgb`, `#rrggbb`, `rgb(r, g, b)`; anything else is white. */
export function parseColor(css: string | undefined): [number, number, number] {
  if (!css) return [255, 255, 255];
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(css.trim());
  if (hex?.[1]) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(css.trim());
  if (rgb) {
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])].map((n) => Math.min(255, n)) as [
      number,
      number,
      number,
    ];
  }
  return [255, 255, 255];
}

/** Composites every pixel over an opaque background colour. Returns a new image. */
export function flattenAlpha(image: RgbaImage, background: string | undefined): RgbaImage {
  const [br, bg, bb] = parseColor(background);
  const src = image.data;
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3]! / 255;
    out[i] = src[i]! * a + br * (1 - a);
    out[i + 1] = src[i + 1]! * a + bg * (1 - a);
    out[i + 2] = src[i + 2]! * a + bb * (1 - a);
    out[i + 3] = 255;
  }
  return { data: out, width: image.width, height: image.height };
}

/**
 * For 1-bit-alpha targets (GIF): pixels below the threshold become fully transparent, the rest
 * are flattened onto the background and made opaque. Reports whether any partial alpha was lost.
 */
export function binarizeAlpha(
  image: RgbaImage,
  background: string | undefined,
  threshold = 128
): { image: RgbaImage; hadPartialAlpha: boolean } {
  const [br, bg, bb] = parseColor(background);
  const src = image.data;
  const out = new Uint8ClampedArray(src.length);
  let hadPartialAlpha = false;
  for (let i = 0; i < src.length; i += 4) {
    const alpha = src[i + 3]!;
    if (alpha > 0 && alpha < 255) hadPartialAlpha = true;
    if (alpha < threshold) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
    } else {
      const a = alpha / 255;
      out[i] = src[i]! * a + br * (1 - a);
      out[i + 1] = src[i + 1]! * a + bg * (1 - a);
      out[i + 2] = src[i + 2]! * a + bb * (1 - a);
      out[i + 3] = 255;
    }
  }
  return { image: { data: out, width: image.width, height: image.height }, hadPartialAlpha };
}

/** Centres `image` on a transparent `width`×`height` canvas (used for square ICO entries). */
export function padToSize(image: RgbaImage, width: number, height: number): RgbaImage {
  if (image.width === width && image.height === height) return image;
  const out = new Uint8ClampedArray(width * height * 4);
  const dx = Math.floor((width - image.width) / 2);
  const dy = Math.floor((height - image.height) / 2);
  for (let y = 0; y < image.height; y++) {
    const srcRow = y * image.width * 4;
    const dstRow = ((y + dy) * width + dx) * 4;
    out.set(image.data.subarray(srcRow, srcRow + image.width * 4), dstRow);
  }
  return { data: out, width, height };
}
