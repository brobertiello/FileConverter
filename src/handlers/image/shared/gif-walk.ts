import { readU16LE } from './metadata/bytes';

/**
 * A walk over a GIF's block structure without decoding any pixels: frame count, per-frame
 * delays, the loop count and whether any frame uses transparency. Pure, so the probe can run
 * it in Node tests and the converter can plan how many times to play the animation.
 */

export interface GifInfo {
  width: number;
  height: number;
  frameCount: number;
  /** Per-frame delay as stored, in milliseconds (0 when a frame carries no timing). */
  delaysMs: number[];
  /**
   * Times the animation repeats after the first play: 0 means forever; null means there is no
   * loop block at all, which players treat as "play once".
   */
  loopCount: number | null;
  hasTransparency: boolean;
}

/** Browsers show frames with a (near) zero delay for 100 ms; converted video should match. */
export const MIN_FRAME_MS = 20;
export const DEFAULT_FRAME_MS = 100;

export function shownDelay(ms: number): number {
  return ms < MIN_FRAME_MS ? DEFAULT_FRAME_MS : ms;
}

/** Seconds one play of the animation takes, as a browser would show it. */
export function animationSeconds(delaysMs: readonly number[]): number {
  return delaysMs.reduce((sum, delay) => sum + shownDelay(delay), 0) / 1000;
}

/**
 * How many times to play an animation for a video: the explicit repeat count, then as many
 * plays as it takes to reach `minSeconds`, whichever is more. Always at least one.
 */
export function playCount(
  oneplaySeconds: number,
  options: { repeat?: number | undefined; minSeconds?: number | undefined }
): number {
  let plays = Math.max(1, Math.round(options.repeat ?? 1));
  if (options.minSeconds !== undefined && options.minSeconds > 0 && oneplaySeconds > 0) {
    plays = Math.max(plays, Math.ceil(options.minSeconds / oneplaySeconds));
  }
  return plays;
}

function skipSubBlocks(bytes: Uint8Array, at: number): number {
  while (at < bytes.length) {
    const length = bytes[at]!;
    at += 1;
    if (length === 0) return at;
    at += length;
  }
  return at;
}

function ascii(bytes: Uint8Array, at: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(at, at + length));
}

export function walkGif(bytes: Uint8Array): GifInfo | null {
  if (bytes.length < 13 || ascii(bytes, 0, 3) !== 'GIF') return null;
  const width = readU16LE(bytes, 6);
  const height = readU16LE(bytes, 8);
  const packed = bytes[10]!;
  let at = 13;
  if (packed & 0x80) at += 3 * (1 << ((packed & 0x07) + 1));

  const delaysMs: number[] = [];
  let loopCount: number | null = null;
  let hasTransparency = false;
  let pendingDelay = 0;
  let pendingTransparent = false;

  while (at < bytes.length) {
    const marker = bytes[at]!;
    if (marker === 0x3b) break; // trailer
    if (marker === 0x21) {
      const label = bytes[at + 1];
      at += 2;
      if (label === 0xf9 && at + 5 <= bytes.length) {
        // Graphic control extension: size 4, flags, delay (centiseconds), transparent index.
        pendingDelay = readU16LE(bytes, at + 2) * 10;
        pendingTransparent = (bytes[at + 1]! & 0x01) !== 0;
      } else if (
        label === 0xff &&
        bytes[at] === 11 &&
        at + 16 <= bytes.length &&
        ascii(bytes, at + 1, 8) === 'NETSCAPE' &&
        bytes[at + 12] === 3 &&
        bytes[at + 13] === 1
      ) {
        loopCount = readU16LE(bytes, at + 14);
      }
      at = skipSubBlocks(bytes, at);
    } else if (marker === 0x2c) {
      if (at + 10 > bytes.length) break;
      const local = bytes[at + 9]!;
      at += 10;
      if (local & 0x80) at += 3 * (1 << ((local & 0x07) + 1));
      at += 1; // LZW minimum code size
      at = skipSubBlocks(bytes, at);
      delaysMs.push(pendingDelay);
      if (pendingTransparent) hasTransparency = true;
      pendingDelay = 0;
      pendingTransparent = false;
    } else {
      break; // unknown block: stop rather than guess at its length
    }
  }

  return { width, height, frameCount: delaysMs.length, delaysMs, loopCount, hasTransparency };
}
