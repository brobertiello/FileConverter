import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { composeGifFrames, type GifPatch } from './animation';

const px = (image: { data: Uint8ClampedArray; width: number }, x: number, y: number) =>
  Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4));

const patch = (
  dims: GifPatch['dims'],
  rgba: [number, number, number, number],
  disposalType = 0,
  delay = 100
): GifPatch => {
  const data = new Uint8ClampedArray(dims.width * dims.height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { dims, delay, disposalType, patch: data };
};

describe('composeGifFrames', () => {
  it('leaves earlier frames in place by default and skips transparent patch pixels', () => {
    const frames = [
      ...composeGifFrames(4, 2, [
        patch({ left: 0, top: 0, width: 4, height: 2 }, [255, 0, 0, 255]),
        patch({ left: 1, top: 0, width: 2, height: 1 }, [0, 255, 0, 255]),
        patch({ left: 0, top: 0, width: 4, height: 2 }, [0, 0, 0, 0]),
      ]),
    ];
    expect(frames).toHaveLength(3);
    expect(px(frames[1]!.image, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(px(frames[1]!.image, 1, 0)).toEqual([0, 255, 0, 255]);
    expect(px(frames[2]!.image, 1, 0)).toEqual([0, 255, 0, 255]); // transparent patch changes nothing
    expect(frames[0]!.delayMs).toBe(100);
  });

  it('clears the rectangle of a frame disposed to background', () => {
    const frames = [
      ...composeGifFrames(3, 1, [
        patch({ left: 0, top: 0, width: 3, height: 1 }, [255, 255, 255, 255]),
        patch({ left: 1, top: 0, width: 1, height: 1 }, [0, 0, 255, 255], 2),
        patch({ left: 2, top: 0, width: 1, height: 1 }, [0, 255, 0, 255]),
      ]),
    ];
    expect(px(frames[1]!.image, 1, 0)).toEqual([0, 0, 255, 255]);
    expect(px(frames[2]!.image, 1, 0)).toEqual([0, 0, 0, 0]); // cleared before frame 3
    expect(px(frames[2]!.image, 0, 0)).toEqual([255, 255, 255, 255]);
  });

  it('restores the previous picture after a frame disposed to previous', () => {
    const frames = [
      ...composeGifFrames(2, 1, [
        patch({ left: 0, top: 0, width: 2, height: 1 }, [10, 20, 30, 255]),
        patch({ left: 0, top: 0, width: 2, height: 1 }, [200, 200, 200, 255], 3),
        patch({ left: 1, top: 0, width: 1, height: 1 }, [0, 0, 0, 255]),
      ]),
    ];
    expect(px(frames[1]!.image, 0, 0)).toEqual([200, 200, 200, 255]);
    expect(px(frames[2]!.image, 0, 0)).toEqual([10, 20, 30, 255]);
    expect(px(frames[2]!.image, 1, 0)).toEqual([0, 0, 0, 255]);
  });

  it('reproduces the two-frame fixture through gifuct-js', async () => {
    const { parseGIF, decompressFrames } = await import('gifuct-js');
    const bytes = readFileSync(
      fileURLToPath(new URL('../../../../fixtures/images/animated.gif', import.meta.url))
    );
    const gif = parseGIF(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const frames = [
      ...composeGifFrames(gif.lsd.width, gif.lsd.height, decompressFrames(gif, true)),
    ];
    expect(frames).toHaveLength(2);
    // Frame 1 is the test pattern (red top-left); frame 2 is its inverse (cyan there).
    const first = px(frames[0]!.image, 2, 2);
    const second = px(frames[1]!.image, 2, 2);
    expect(first[0]).toBeGreaterThan(200);
    expect(first[1]).toBeLessThan(60);
    expect(second[0]).toBeLessThan(60);
    expect(second[1]).toBeGreaterThan(200);
  });
});
