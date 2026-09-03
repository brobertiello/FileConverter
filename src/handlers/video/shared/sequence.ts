import { LIMITS } from '../../../config/limits';
import { ConversionError } from '../../../core/errors';
import { labelForMime } from '../../../core/formats';
import type {
  ConvertInput,
  ConvertOptions,
  ConvertResult,
  InputPart,
  MimeType,
  ProgressCallback,
  SequenceOptions,
} from '../../../core/types';
import { decodeImage } from '../../image/shared/decode';
import { readImageMetadata } from '../../image/shared/metadata';
import { parseExif } from '../../image/shared/metadata/exif';
import { toImageData } from '../../image/shared/pixels';
import { fitDimensions } from '../../image/shared/resize';
import { createComposer, even, presetSize, type Composer } from './compose';
import { codecLabel } from './plan';

/**
 * An ordered set of images → video or animated GIF. A timelapse shows each image for one frame;
 * a slideshow holds each for a few seconds, optionally dissolving between them. Images are
 * decoded one at a time through the image pipeline (so HEIC, orientation and colour profiles
 * behave as they do everywhere else) and painted onto one frame size.
 */

export const SEQUENCE_DEFAULTS: Required<SequenceOptions> = {
  order: 'name',
  mode: 'timelapse',
  fps: 12,
  secondsPerImage: 3,
  fit: 'contain',
  crossfade: false,
};

const CROSSFADE_SECONDS = 0.5;
const CROSSFADE_FPS = 24;
const SOURCE_LONG_EDGE = 1920;
const EXIF_DATE_TIME_ORIGINAL = 0x9003;

const naturalCompare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;

/** Sorts sequence entries by name (natural), capture time (EXIF), or leaves them as added. */
export function orderParts<T extends { name: string; captured: string | null }>(
  parts: readonly T[],
  order: SequenceOptions['order']
): T[] {
  const copy = [...parts];
  if (order === 'added') return copy;
  if (order === 'captured') {
    return copy.sort((a, b) => {
      if (a.captured && b.captured && a.captured !== b.captured)
        return a.captured < b.captured ? -1 : 1;
      if (a.captured && !b.captured) return -1;
      if (!a.captured && b.captured) return 1;
      return naturalCompare(a.name, b.name);
    });
  }
  return copy.sort((a, b) => naturalCompare(a.name, b.name));
}

/** `YYYY:MM:DD HH:MM:SS` from EXIF DateTimeOriginal, which sorts correctly as text. */
export function capturedAt(bytes: Uint8Array, mime: MimeType): string | null {
  const metadata = readImageMetadata(bytes, mime);
  if (!metadata.exif) return null;
  const parsed = parseExif(metadata.exif);
  const entry = parsed?.exif?.find((e) => e.tag === EXIF_DATE_TIME_ORIGINAL);
  if (!entry || entry.type !== 2) return null;
  const text = new TextDecoder('latin1').decode(entry.data).replace(/\0+$/, '').trim();
  return /^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/.test(text) ? text : null;
}

async function decodeToBitmap(part: InputPart, bytes: Uint8Array): Promise<ImageBitmap> {
  const decoded = await decodeImage({
    bytes,
    blob: part.blob,
    mime: part.mime,
    metadata: readImageMetadata(bytes, part.mime),
    mode: 'managed',
  });
  return createImageBitmap(toImageData(decoded), { premultiplyAlpha: 'none' });
}

function compactSequence(seq: SequenceOptions | undefined): Partial<Required<SequenceOptions>> {
  const out: Partial<Required<SequenceOptions>> = {};
  if (!seq) return out;
  if (seq.order !== undefined) out.order = seq.order;
  if (seq.mode !== undefined) out.mode = seq.mode;
  if (seq.fps !== undefined && seq.fps > 0) out.fps = seq.fps;
  if (seq.secondsPerImage !== undefined && seq.secondsPerImage > 0)
    out.secondsPerImage = seq.secondsPerImage;
  if (seq.fit !== undefined) out.fit = seq.fit;
  if (seq.crossfade !== undefined) out.crossfade = seq.crossfade;
  return out;
}

export async function imagesToVideo(
  input: ConvertInput,
  output: MimeType,
  options: ConvertOptions,
  onProgress: ProgressCallback
): Promise<ConvertResult> {
  const parts = input.parts && input.parts.length > 0 ? input.parts : [input];
  if (parts.length > LIMITS.sequenceMaxImages) {
    throw new ConversionError(
      'too-large',
      `${parts.length} images is more than one video can take here; the limit is ${LIMITS.sequenceMaxImages}.`
    );
  }
  const seq: Required<SequenceOptions> = {
    ...SEQUENCE_DEFAULTS,
    ...compactSequence(options.sequence),
  };
  const toGif = output === 'image/gif';
  const warnings: string[] = [];
  onProgress({ phase: 'decoding', ratio: Number.NaN });

  // Bytes are read once per image and reused for ordering and decoding.
  const entries = await Promise.all(
    parts.map(async (part) => {
      const bytes = new Uint8Array(await part.blob.arrayBuffer());
      return {
        part,
        bytes,
        name: part.name,
        captured: seq.order === 'captured' ? capturedAt(bytes, part.mime) : null,
      };
    })
  );
  const ordered = orderParts(entries, seq.order);
  if (seq.order === 'captured' && ordered.some((e) => e.captured === null)) {
    warnings.push('Some images have no capture time in their EXIF; those were sorted by name.');
  }

  // The first decodable image sets the frame size.
  let first: { bitmap: ImageBitmap; index: number } | null = null;
  const failed: string[] = [];
  for (let i = 0; i < ordered.length && !first; i++) {
    const entry = ordered[i]!;
    try {
      first = { bitmap: await decodeToBitmap(entry.part, entry.bytes), index: i };
    } catch {
      failed.push(entry.name);
    }
  }
  if (!first) throw new ConversionError('decode-failed', 'None of the images could be decoded.');

  const preset = presetSize(options.framePreset);
  let size =
    preset ??
    fitDimensions(first.bitmap.width, first.bitmap.height, {
      maxWidth: SOURCE_LONG_EDGE,
      maxHeight: SOURCE_LONG_EDGE,
      ...(options.resize ?? {}),
    });
  if (toGif) {
    const capped = fitDimensions(size.width, size.height, { maxWidth: LIMITS.gifMaxWidth });
    if (capped.width !== size.width) {
      warnings.push(
        `Scaled to ${capped.width}×${capped.height}; GIFs get very large above ${LIMITS.gifMaxWidth} px wide.`
      );
    }
    size = capped;
  }
  const width = toGif ? size.width : even(size.width);
  const height = toGif ? size.height : even(size.height);

  const totalBytes = parts.reduce((sum, part) => sum + part.blob.size, 0);
  const composer: Composer | null = toGif
    ? null
    : await createComposer({
        output,
        width,
        height,
        options,
        inputBytes: totalBytes,
        ...(seq.mode === 'timelapse' ? { fps: seq.fps } : {}),
      });
  const canvas = composer ? composer.canvas : new OffscreenCanvas(width, height);
  const ctx = composer ? composer.ctx : canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new ConversionError('encode-failed', 'Could not create a drawing context.');
  const background = options.background ?? '#0f172a';

  const gifenc = toGif ? await import('gifenc') : null;
  const gif = gifenc ? gifenc.GIFEncoder() : null;
  const emit = async (timestamp: number, duration: number) => {
    if (composer) {
      await composer.addFrame(timestamp, duration);
      return;
    }
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const palette = gifenc!.quantize(rgba, 256, { format: 'rgb565' });
    const index = gifenc!.applyPalette(rgba, palette, 'rgb565');
    gif!.writeFrame(index, width, height, {
      palette,
      delay: Math.round(duration * 1000),
      repeat: 0,
    });
  };
  const paint = (bitmap: ImageBitmap, alpha = 1) => {
    const scale =
      seq.fit === 'cover'
        ? Math.max(width / bitmap.width, height / bitmap.height)
        : Math.min(width / bitmap.width, height / bitmap.height);
    const w = bitmap.width * scale;
    const h = bitmap.height * scale;
    ctx.globalAlpha = alpha;
    ctx.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h);
    ctx.globalAlpha = 1;
  };
  const clear = () => {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  };

  const hold = seq.mode === 'timelapse' ? 1 / seq.fps : seq.secondsPerImage;
  const dissolve = seq.mode === 'slideshow' && seq.crossfade && !toGif && hold > CROSSFADE_SECONDS;
  if (seq.mode === 'slideshow' && seq.crossfade && toGif) {
    warnings.push('GIF slideshows have no dissolve; images cut from one to the next.');
  }

  let clock = 0;
  let shown = 0;
  let previous: ImageBitmap | null = null;
  try {
    if (composer) await composer.start();
    for (let i = first.index; i < ordered.length; i++) {
      const entry = ordered[i]!;
      let bitmap: ImageBitmap;
      if (i === first.index) bitmap = first.bitmap;
      else {
        try {
          bitmap = await decodeToBitmap(entry.part, entry.bytes);
        } catch {
          failed.push(entry.name);
          continue;
        }
      }
      if (dissolve && previous) {
        const steps = Math.round(CROSSFADE_SECONDS * CROSSFADE_FPS);
        for (let step = 1; step <= steps; step++) {
          clear();
          paint(previous);
          paint(bitmap, step / steps);
          await emit(clock, 1 / CROSSFADE_FPS);
          clock += 1 / CROSSFADE_FPS;
        }
        clear();
        paint(bitmap);
        await emit(clock, hold - CROSSFADE_SECONDS);
        clock += hold - CROSSFADE_SECONDS;
      } else {
        clear();
        paint(bitmap);
        await emit(clock, hold);
        clock += hold;
      }
      previous?.close();
      previous = bitmap;
      shown += 1;
      onProgress({ phase: 'encoding', ratio: (i + 1) / ordered.length });
    }
    previous?.close();
    if (shown === 0)
      throw new ConversionError('decode-failed', 'None of the images could be decoded.');
    onProgress({ phase: 'finalizing', ratio: 1 });

    let blob: Blob;
    if (composer) {
      blob = await composer.finish(output);
      warnings.unshift(
        `${shown} images as ${codecLabel(composer.codec)}, ${seq.mode === 'timelapse' ? `${seq.fps} fps` : `${seq.secondsPerImage} s each`}, ${clock.toFixed(1)} s.`
      );
    } else {
      gif!.finish();
      const bytes = gif!.bytes();
      blob = new Blob(
        [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
        { type: 'image/gif' }
      );
      warnings.unshift(`${shown} images as an animated GIF, ${clock.toFixed(1)} s, looping.`);
    }
    if (failed.length) {
      const shownNames = failed.slice(0, 3).join(', ');
      warnings.push(
        `${failed.length} ${failed.length === 1 ? 'image' : 'images'} could not be decoded and ${failed.length === 1 ? 'was' : 'were'} skipped: ${shownNames}${failed.length > 3 ? ', …' : ''}.`
      );
    }
    if (seq.fit === 'cover') warnings.push('Images were cropped to fill the frame.');
    else
      warnings.push(
        `Images that do not match ${width}×${height} were letterboxed onto ${background}.`
      );
    return { blob, mime: output, warnings, dimensions: { width, height }, duration: clock };
  } catch (error) {
    previous?.close();
    if (composer) await composer.discard();
    throw error;
  }
}

export function describeSequenceTarget(output: MimeType): string {
  return output === 'image/gif' ? 'an animated GIF' : `a ${labelForMime(output)} video`;
}
