import { AudioSampleSink, CanvasSink, EncodedPacketSink, type Input } from 'mediabunny';
import { LIMITS } from '../config/limits';
import { PeakAccumulator } from '../handlers/audio/shared/peaks';
import { renderWaveform } from '../handlers/audio/shared/render';
import { decodeImage } from '../handlers/image/shared/decode';
import { readImageMetadata } from '../handlers/image/shared/metadata';
import { applyOrientation } from '../handlers/image/shared/orientation';
import { toImageData } from '../handlers/image/shared/pixels';
import { inspectMedia, openInput } from '../handlers/video/shared/inspect';
import { displaySize } from '../handlers/video/shared/plan';
import type { FileFacts } from './facts';
import { formatForMime } from './formats';
import type { ConvertInput } from './types';

/**
 * A small picture of a file the user just added, made in a pool worker after the probe: the
 * image itself, one frame of a video, the cover art of a song or its waveform. Rows show it as
 * a thumbnail and the inspector at full panel width. Everything is best effort: whatever cannot
 * be decoded here simply keeps its category glyph, and nothing is ever bigger than a few
 * hundred pixels on its longest edge.
 */

export type PreviewKind = 'picture' | 'frame' | 'artwork' | 'waveform';

export interface Preview {
  kind: PreviewKind;
  /** A WebP where the browser can encode one, else a PNG. */
  blob: Blob;
  width: number;
  height: number;
}

/** Longest edge of a preview in pixels: enough for the inspector, cheap to keep per row. */
export const PREVIEW_EDGE = 640;
/** Formats without a browser decoder are decoded in full for a preview only up to this size. */
export const PREVIEW_DECODE_MEGAPIXELS = 30;
/** A waveform preview decodes the whole recording; longer ones keep the glyph. */
export const PREVIEW_WAVEFORM_MAX_SECONDS = 20 * 60;

const WAVEFORM_SIZE = { width: 480, height: 120 };
/** violet-300: the tone the app uses for everything audio. */
const WAVEFORM_COLOR = '#c4b5fd';

/** Shrinks to fit `edge` on the longest side, keeping the proportions; never enlarges. */
export function fitEdge(
  width: number,
  height: number,
  edge = PREVIEW_EDGE
): { width: number; height: number } {
  const longest = Math.max(width, height, 1);
  const ratio = longest > edge ? edge / longest : 1;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

/** Sample time for a video's poster frame: a little way in, past any fade from black. */
export function posterTime(duration: number): number {
  return Math.max(0, Math.min(duration * 0.1, 3));
}

function canDraw(): boolean {
  return typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined';
}

async function encodeCanvas(canvas: OffscreenCanvas, kind: PreviewKind): Promise<Preview> {
  let blob: Blob;
  try {
    blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 });
  } catch {
    blob = await canvas.convertToBlob();
  }
  return { kind, blob, width: canvas.width, height: canvas.height };
}

async function fromBitmap(bitmap: ImageBitmap, kind: PreviewKind): Promise<Preview> {
  try {
    const size = fitEdge(bitmap.width, bitmap.height);
    const canvas = new OffscreenCanvas(size.width, size.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create a drawing context.');
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    return await encodeCanvas(canvas, kind);
  } finally {
    bitmap.close();
  }
}

/** Lets the decoder shrink while decoding, which is far cheaper than decoding in full first. */
function resizeWhileDecoding(width: number, height: number): ImageBitmapOptions {
  const size = fitEdge(width, height);
  if (size.width === width && size.height === height) return {};
  return { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'medium' };
}

async function previewImage(input: ConvertInput, facts: FileFacts | null): Promise<Preview | null> {
  // An SVG is its own preview: the inspector shows the file itself, crisp at any size.
  if (input.mime === 'image/svg+xml') return null;
  const dims = facts?.kind === 'image' ? facts.dimensions : undefined;
  if (dims && dims.width * dims.height > LIMITS.maxImageMegapixels * 1e6) return null;
  try {
    const bitmap = await createImageBitmap(input.blob, {
      imageOrientation: 'from-image',
      colorSpaceConversion: 'default',
      ...(dims ? resizeWhileDecoding(dims.width, dims.height) : {}),
    });
    return await fromBitmap(bitmap, 'picture');
  } catch {
    // No browser decoder for this format (HEIC, TIFF, sometimes AVIF): the codecs take over.
  }
  if (dims && dims.width * dims.height > PREVIEW_DECODE_MEGAPIXELS * 1e6) return null;
  const bytes = new Uint8Array(await input.blob.arrayBuffer());
  const metadata = readImageMetadata(bytes, input.mime);
  const decoded = await decodeImage({
    bytes,
    blob: input.blob,
    mime: input.mime,
    metadata,
    mode: 'managed',
  });
  const image =
    !decoded.oriented && metadata.orientation > 1
      ? applyOrientation(decoded, metadata.orientation)
      : decoded;
  const bitmap = await createImageBitmap(
    toImageData(image),
    resizeWhileDecoding(image.width, image.height)
  );
  return fromBitmap(bitmap, 'picture');
}

/** One decoded frame near the start, from the nearest keyframe so it costs a single decode. */
async function previewFrame(mbInput: Input): Promise<Preview | null> {
  const track = await mbInput.getPrimaryVideoTrack();
  if (!track) return previewSound(mbInput);
  const info = await inspectMedia(mbInput);
  if (!info.video?.canDecode) return null;
  const size = fitEdge(displaySize(info.video).width, displaySize(info.video).height);
  const key = await new EncodedPacketSink(track).getKeyPacket(posterTime(info.duration), {
    verifyKeyPackets: true,
  });
  const at = key ? key.timestamp : await track.getFirstTimestamp();
  const sink = new CanvasSink(track, { width: size.width, height: size.height, fit: 'fill' });
  const wrapped = await sink.getCanvas(at);
  if (!wrapped) return null;
  return encodeCanvas(wrapped.canvas as OffscreenCanvas, 'frame');
}

/** The cover art carried in the tags, already read by the probe as a data URL. */
async function previewArtwork(dataUrl: string): Promise<Preview | null> {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return null;
  const header = dataUrl.slice(0, comma);
  const type = header.slice('data:'.length, header.indexOf(';')) || 'image/jpeg';
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const bitmap = await createImageBitmap(new Blob([bytes], { type }));
  return fromBitmap(bitmap, 'artwork');
}

/** The whole recording reduced to one number per pixel column, drawn as a mirrored waveform. */
async function previewSound(mbInput: Input): Promise<Preview | null> {
  const track = await mbInput.getPrimaryAudioTrack();
  if (!track) return null;
  const info = await inspectMedia(mbInput);
  const source = info.audio[0];
  if (!source?.canDecode || !(info.duration > 0) || info.duration > PREVIEW_WAVEFORM_MAX_SECONDS) {
    return null;
  }
  const totalFrames = Math.max(1, Math.round(info.duration * source.sampleRate));
  const peaks = new PeakAccumulator(1, WAVEFORM_SIZE.width, totalFrames);
  let planes: Float32Array[] = [];
  let mono = new Float32Array(0);
  for await (const sample of new AudioSampleSink(track).samples()) {
    const frames = sample.numberOfFrames;
    const channels = sample.numberOfChannels;
    if (planes.length !== channels || (planes[0]?.length ?? 0) < frames) {
      planes = Array.from({ length: channels }, () => new Float32Array(frames));
    }
    for (let c = 0; c < channels; c++) {
      sample.copyTo(planes[c]!, { planeIndex: c, format: 'f32-planar', frameCount: frames });
    }
    sample.close();
    if (mono.length < frames) mono = new Float32Array(frames);
    const view = mono.subarray(0, frames);
    view.fill(0);
    for (let c = 0; c < channels; c++) {
      const plane = planes[c]!;
      for (let i = 0; i < frames; i++) view[i] = view[i]! + plane[i]! / channels;
    }
    peaks.push([view], frames);
  }
  const loudest = peaks.finish();
  const { image } = renderWaveform(
    WAVEFORM_SIZE.width,
    WAVEFORM_SIZE.height,
    peaks.channels,
    loudest,
    { style: 'mirror', color: WAVEFORM_COLOR, background: 'transparent' }
  );
  const bitmap = await createImageBitmap(toImageData(image));
  return fromBitmap(bitmap, 'waveform');
}

async function previewAudio(input: ConvertInput, facts: FileFacts | null): Promise<Preview | null> {
  if (facts?.kind === 'media' && facts.artworkPreview) {
    try {
      const art = await previewArtwork(facts.artworkPreview.dataUrl);
      if (art) return art;
    } catch {
      // A cover the browser cannot decode: the waveform instead.
    }
  }
  let blob = input.blob;
  if (input.mime === 'audio/aiff') {
    const { aiffToWav } = await import('../handlers/audio/shared/aiff');
    blob = new Blob([aiffToWav(new Uint8Array(await blob.arrayBuffer())).wav], {
      type: 'audio/wav',
    });
  }
  return previewSound(await openInput(blob));
}

/**
 * The preview for a file, or null when there is nothing cheap and safe to show. Never throws:
 * a file that cannot be previewed is still a file that may well convert.
 */
export async function makePreview(
  input: ConvertInput,
  facts: FileFacts | null
): Promise<Preview | null> {
  if (!canDraw()) return null;
  const category = formatForMime(input.mime)?.category;
  try {
    if (category === 'image') return await previewImage(input, facts);
    if (category === 'video') return await previewFrame(await openInput(input.blob));
    if (category === 'audio') return await previewAudio(input, facts);
    return null;
  } catch {
    return null;
  }
}
