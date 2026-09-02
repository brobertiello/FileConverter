import type { RgbaImage } from '../types';

/**
 * 24-bit bottom-up BMP with a BITMAPINFOHEADER. Alpha is not representable here, so the
 * pipeline flattens before calling this. Pure and synchronous.
 */
export function encodeBmp(image: RgbaImage): Uint8Array<ArrayBuffer> {
  const { width, height, data } = image;
  const stride = (width * 3 + 3) & ~3;
  const pixelBytes = stride * height;
  const headerBytes = 14 + 40;
  const out = new Uint8Array(headerBytes + pixelBytes);
  const view = new DataView(out.buffer);

  out[0] = 0x42; // B
  out[1] = 0x4d; // M
  view.setUint32(2, out.length, true);
  view.setUint32(10, headerBytes, true);

  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(30, 0, true);
  view.setUint32(34, pixelBytes, true);
  view.setInt32(38, 2835, true);
  view.setInt32(42, 2835, true);

  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * width * 4;
    const dstRow = headerBytes + y * stride;
    for (let x = 0; x < width; x++) {
      const s = srcRow + x * 4;
      const d = dstRow + x * 3;
      out[d] = data[s + 2]!;
      out[d + 1] = data[s + 1]!;
      out[d + 2] = data[s]!;
    }
  }
  return out;
}
