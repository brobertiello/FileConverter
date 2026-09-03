import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { animationSeconds, playCount, shownDelay, walkGif } from './gif-walk';

const fixture = (name: string) =>
  new Uint8Array(
    readFileSync(fileURLToPath(new URL(`../../../../fixtures/images/${name}`, import.meta.url)))
  );

describe('walkGif', () => {
  it('counts the frames, delays and loop block of an animated GIF without decoding pixels', () => {
    const info = walkGif(fixture('animated.gif'));
    expect(info).not.toBeNull();
    expect(info!.width).toBe(64);
    expect(info!.height).toBe(48);
    expect(info!.frameCount).toBe(2);
    expect(info!.delaysMs).toEqual([100, 100]);
    expect(info!.loopCount).toBe(0); // NETSCAPE 0 = forever
    expect(info!.hasTransparency).toBe(false);
  });

  it('sees a still GIF as one frame (gifenc writes a loop block even then)', () => {
    const info = walkGif(fixture('static.gif'));
    expect(info!.frameCount).toBe(1);
    expect(info!.loopCount).toBe(0);
  });

  it('reads a hand-built GIF without a loop block, with a delay and transparency', () => {
    const gif = new Uint8Array([
      ...'GIF89a'.split('').map((c) => c.charCodeAt(0)),
      2,
      0,
      1,
      0,
      0x00,
      0,
      0, // 2×1, no global colour table
      0x21,
      0xf9,
      0x04,
      0x01,
      0x05,
      0x00,
      0x00,
      0x00, // GCE: transparent, delay 5 cs
      0x2c,
      0,
      0,
      0,
      0,
      2,
      0,
      1,
      0,
      0x80,
      0,
      0,
      0,
      255,
      255,
      255, // descriptor + 2-entry LCT
      0x02,
      0x02,
      0x44,
      0x01,
      0x00, // LZW min code size, one data sub-block, terminator
      0x3b,
    ]);
    const info = walkGif(gif);
    expect(info).toEqual({
      width: 2,
      height: 1,
      frameCount: 1,
      delaysMs: [50],
      loopCount: null,
      hasTransparency: true,
    });
  });

  it('rejects anything that is not a GIF', () => {
    expect(walkGif(fixture('pattern.png'))).toBeNull();
    expect(walkGif(new Uint8Array(3))).toBeNull();
  });
});

describe('timing', () => {
  it('shows near-zero delays for 100 ms like browsers do', () => {
    expect(shownDelay(0)).toBe(100);
    expect(shownDelay(10)).toBe(100);
    expect(shownDelay(20)).toBe(20);
    expect(shownDelay(40)).toBe(40);
    expect(animationSeconds([0, 40, 100])).toBeCloseTo(0.24);
  });

  it('plays as many times as the repeat count or the minimum length asks, at least once', () => {
    expect(playCount(0.2, {})).toBe(1);
    expect(playCount(0.2, { repeat: 3 })).toBe(3);
    expect(playCount(0.2, { minSeconds: 1 })).toBe(5);
    expect(playCount(0.2, { repeat: 2, minSeconds: 1 })).toBe(5);
    expect(playCount(0.2, { repeat: 10, minSeconds: 1 })).toBe(10);
    expect(playCount(0, { minSeconds: 10 })).toBe(1);
    expect(playCount(0.3, { repeat: 0 })).toBe(1);
  });
});
