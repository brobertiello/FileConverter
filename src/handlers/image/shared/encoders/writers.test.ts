import { describe, expect, it } from 'vitest';
import { makeImage } from '../pixels';
import { encodeBmp } from './bmp';
import { buildIco, normaliseIcoSizes } from './ico';

describe('encodeBmp', () => {
  it('writes a 24-bit bottom-up bitmap with padded rows', () => {
    const image = makeImage(3, 2);
    // top-left red, bottom-right blue
    image.data.set([255, 0, 0, 255], 0);
    image.data.set([0, 0, 255, 255], (1 * 3 + 2) * 4);
    const bmp = encodeBmp(image);
    const view = new DataView(bmp.buffer);
    expect(String.fromCharCode(bmp[0]!, bmp[1]!)).toBe('BM');
    expect(view.getUint32(2, true)).toBe(bmp.length);
    expect(view.getUint32(10, true)).toBe(54);
    expect(view.getInt32(18, true)).toBe(3);
    expect(view.getInt32(22, true)).toBe(2);
    expect(view.getUint16(28, true)).toBe(24);
    const stride = 12; // 3 * 3 = 9, padded to 12
    expect(bmp.length).toBe(54 + stride * 2);
    // Bottom row of the image is the first stored row: its last pixel is blue (BGR order).
    expect(Array.from(bmp.subarray(54 + 6, 54 + 9))).toEqual([255, 0, 0]);
    // Top row is stored second: its first pixel is red.
    expect(Array.from(bmp.subarray(54 + stride, 54 + stride + 3))).toEqual([0, 0, 255]);
  });
});

describe('ICO container', () => {
  it('normalises requested sizes', () => {
    expect(normaliseIcoSizes(undefined)).toEqual([16, 32, 48, 256]);
    expect(normaliseIcoSizes([48, 16, 16, 300, 0, 32.4])).toEqual([16, 32, 48]);
  });

  it('lays out the directory and entry offsets', () => {
    const a = new Uint8Array([1, 2, 3]);
    const b = new Uint8Array([4, 5, 6, 7]);
    const ico = buildIco([
      { size: 16, png: a },
      { size: 256, png: b },
    ]);
    const view = new DataView(ico.buffer);
    expect(view.getUint16(2, true)).toBe(1); // type: icon
    expect(view.getUint16(4, true)).toBe(2);
    expect([ico[6], ico[7]]).toEqual([16, 16]);
    expect([ico[22], ico[23]]).toEqual([0, 0]); // 256 is encoded as 0
    expect(view.getUint32(14, true)).toBe(3);
    expect(view.getUint32(18, true)).toBe(38);
    expect(view.getUint32(30, true)).toBe(4);
    expect(view.getUint32(34, true)).toBe(41);
    expect(Array.from(ico.subarray(38, 41))).toEqual([1, 2, 3]);
    expect(Array.from(ico.subarray(41))).toEqual([4, 5, 6, 7]);
  });
});
