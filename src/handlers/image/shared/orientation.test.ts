import { describe, expect, it } from 'vitest';
import { applyOrientation } from './orientation';
import { makeImage } from './pixels';

/** 3 wide × 2 tall; pixel value = its source index so positions are easy to read back. */
function sample() {
  const image = makeImage(3, 2);
  for (let i = 0; i < 6; i++) image.data.set([i, i, i, 255], i * 4);
  return image;
}

/** Index of the source pixel now sitting at destination (x, y). */
function at(image: { data: Uint8ClampedArray; width: number }, x: number, y: number) {
  return image.data[(y * image.width + x) * 4];
}

// Source layout:   0 1 2
//                  3 4 5
describe('applyOrientation', () => {
  it('leaves orientation 1 (and nonsense values) untouched', () => {
    const image = sample();
    expect(applyOrientation(image, 1)).toBe(image);
    expect(applyOrientation(image, 0)).toBe(image);
    expect(applyOrientation(image, 9)).toBe(image);
  });

  it('2: mirrors horizontally', () => {
    const out = applyOrientation(sample(), 2);
    expect([at(out, 0, 0), at(out, 1, 0), at(out, 2, 0)]).toEqual([2, 1, 0]);
    expect([at(out, 0, 1), at(out, 2, 1)]).toEqual([5, 3]);
  });

  it('3: rotates 180°', () => {
    const out = applyOrientation(sample(), 3);
    expect([at(out, 0, 0), at(out, 1, 0), at(out, 2, 0)]).toEqual([5, 4, 3]);
    expect([at(out, 0, 1), at(out, 2, 1)]).toEqual([2, 0]);
  });

  it('4: mirrors vertically', () => {
    const out = applyOrientation(sample(), 4);
    expect([at(out, 0, 0), at(out, 2, 0)]).toEqual([3, 5]);
    expect([at(out, 0, 1), at(out, 2, 1)]).toEqual([0, 2]);
  });

  it('5: transposes', () => {
    const out = applyOrientation(sample(), 5);
    expect([out.width, out.height]).toEqual([2, 3]);
    // Row y of the output is column y of the source.
    expect([at(out, 0, 0), at(out, 1, 0)]).toEqual([0, 3]);
    expect([at(out, 0, 2), at(out, 1, 2)]).toEqual([2, 5]);
  });

  it('6: rotates 90° clockwise', () => {
    const out = applyOrientation(sample(), 6);
    expect([out.width, out.height]).toEqual([2, 3]);
    // Top row becomes the right column.
    expect([at(out, 1, 0), at(out, 1, 1), at(out, 1, 2)]).toEqual([0, 1, 2]);
    expect([at(out, 0, 0), at(out, 0, 1), at(out, 0, 2)]).toEqual([3, 4, 5]);
  });

  it('7: transverses', () => {
    const out = applyOrientation(sample(), 7);
    expect([out.width, out.height]).toEqual([2, 3]);
    expect([at(out, 0, 0), at(out, 1, 0)]).toEqual([5, 2]);
    expect([at(out, 0, 2), at(out, 1, 2)]).toEqual([3, 0]);
  });

  it('8: rotates 90° counter-clockwise', () => {
    const out = applyOrientation(sample(), 8);
    expect([out.width, out.height]).toEqual([2, 3]);
    // Top row becomes the left column, bottom to top.
    expect([at(out, 0, 0), at(out, 0, 1), at(out, 0, 2)]).toEqual([2, 1, 0]);
    expect([at(out, 1, 0), at(out, 1, 1), at(out, 1, 2)]).toEqual([5, 4, 3]);
  });

  it('applying 6 then 8 restores the original', () => {
    const image = sample();
    const back = applyOrientation(applyOrientation(image, 6), 8);
    expect(Array.from(back.data)).toEqual(Array.from(image.data));
  });
});
