import { ConversionError } from '../../../core/errors';
import { labelForMime } from '../../../core/formats';
import type { MimeType } from '../../../core/types';
import type { RgbaImage } from './types';

/**
 * Frame-by-frame decoding of animated images. Two roads: WebCodecs' `ImageDecoder` where the
 * browser has it (Chromium; handles GIF, animated WebP and APNG alike), else a pure GIF decoder
 * (gifuct-js) whose frames are composited here, disposal rules and all, so the result matches
 * what a browser would paint.
 *
 * Frames are yielded one at a time and are only valid until the generator resumes; draw them
 * before asking for the next one.
 */

export type AnimationFrame =
  | { kind: 'frame'; frame: VideoFrame; durationMs: number; close(): void }
  | { kind: 'pixels'; image: RgbaImage; durationMs: number; close(): void };

/** One decoded GIF frame as gifuct-js hands it over: a rectangle of RGBA pixels to composite. */
export interface GifPatch {
  dims: { width: number; height: number; top: number; left: number };
  delay: number;
  disposalType: number;
  patch: Uint8ClampedArray;
}

/** Copies opaque patch pixels onto the screen (GIF transparency is 1-bit, so no blending). */
function blit(screen: Uint8ClampedArray, screenWidth: number, screenHeight: number, f: GifPatch) {
  const { width, height, top, left } = f.dims;
  for (let y = 0; y < height; y++) {
    const sy = top + y;
    if (sy < 0 || sy >= screenHeight) continue;
    for (let x = 0; x < width; x++) {
      const sx = left + x;
      if (sx < 0 || sx >= screenWidth) continue;
      const from = (y * width + x) * 4;
      if (f.patch[from + 3] === 0) continue;
      const to = (sy * screenWidth + sx) * 4;
      screen[to] = f.patch[from]!;
      screen[to + 1] = f.patch[from + 1]!;
      screen[to + 2] = f.patch[from + 2]!;
      screen[to + 3] = 255;
    }
  }
}

function clearRect(
  screen: Uint8ClampedArray,
  screenWidth: number,
  screenHeight: number,
  rect: GifPatch['dims']
) {
  for (let y = rect.top; y < Math.min(rect.top + rect.height, screenHeight); y++) {
    const start = (y * screenWidth + Math.max(0, rect.left)) * 4;
    const end = (y * screenWidth + Math.min(rect.left + rect.width, screenWidth)) * 4;
    if (end > start) screen.fill(0, start, end);
  }
}

/**
 * Composites decoded GIF patches into full frames. Disposal 2 clears the previous frame's
 * rectangle to transparent, disposal 3 restores what was there before it was drawn, anything
 * else leaves the frame in place. Pure, so it is unit-tested against the fixtures.
 */
export function* composeGifFrames(
  width: number,
  height: number,
  patches: Iterable<GifPatch>
): Generator<{ image: RgbaImage; delayMs: number }, void, void> {
  const screen = new Uint8ClampedArray(width * height * 4);
  let previous: Uint8ClampedArray | null = null;
  let previousFrame: GifPatch | null = null;
  for (const patch of patches) {
    if (previousFrame) {
      if (previousFrame.disposalType === 2) clearRect(screen, width, height, previousFrame.dims);
      else if (previousFrame.disposalType === 3 && previous) screen.set(previous);
    }
    if (patch.disposalType === 3) previous = screen.slice();
    blit(screen, width, height, patch);
    previousFrame = patch;
    yield { image: { data: screen.slice(), width, height }, delayMs: patch.delay };
  }
}

async function* decodeWithImageDecoder(
  buffer: ArrayBuffer,
  mime: MimeType
): AsyncGenerator<AnimationFrame, void, void> {
  const decoder = new ImageDecoder({ data: buffer, type: mime, preferAnimation: true });
  try {
    await decoder.completed;
    await decoder.tracks.ready;
    const track = decoder.tracks.selectedTrack;
    const count = track?.frameCount ?? 1;
    for (let index = 0; index < count; index++) {
      const { image } = await decoder.decode({ frameIndex: index, completeFramesOnly: true });
      yield {
        kind: 'frame',
        frame: image,
        durationMs: image.duration ? image.duration / 1000 : 0,
        close: () => image.close(),
      };
    }
  } finally {
    decoder.close();
  }
}

async function* decodeGifInJs(buffer: ArrayBuffer): AsyncGenerator<AnimationFrame, void, void> {
  const { parseGIF, decompressFrames } = await import('gifuct-js');
  const gif = parseGIF(buffer);
  const frames = decompressFrames(gif, true);
  for (const frame of composeGifFrames(gif.lsd.width, gif.lsd.height, frames)) {
    yield { kind: 'pixels', image: frame.image, durationMs: frame.delayMs, close: () => {} };
  }
}

async function imageDecoderCanDecode(mime: MimeType): Promise<boolean> {
  if (typeof ImageDecoder === 'undefined') return false;
  try {
    return await ImageDecoder.isTypeSupported(mime);
  } catch {
    return false;
  }
}

/** Every frame of an animated image, in order, with the delay the file asks for. */
export async function* decodeAnimation(
  blob: Blob,
  mime: MimeType
): AsyncGenerator<AnimationFrame, void, void> {
  const buffer = await blob.arrayBuffer();
  if (await imageDecoderCanDecode(mime)) {
    try {
      yield* decodeWithImageDecoder(buffer, mime);
      return;
    } catch (error) {
      if (mime !== 'image/gif') {
        throw new ConversionError(
          'decode-failed',
          `Could not decode the frames of this ${labelForMime(mime)} file.`,
          error instanceof Error ? `${error.name}: ${error.message}` : String(error)
        );
      }
      // fall through to the pure decoder
    }
  }
  if (mime !== 'image/gif') {
    throw new ConversionError(
      'unsupported-here',
      `This browser cannot decode animated ${labelForMime(mime)} frame by frame.`
    );
  }
  try {
    yield* decodeGifInJs(buffer);
  } catch (error) {
    if (error instanceof ConversionError) throw error;
    throw new ConversionError(
      'decode-failed',
      'Could not decode the frames of this GIF. It may be corrupt.',
      error instanceof Error ? `${error.name}: ${error.message}` : String(error)
    );
  }
}
