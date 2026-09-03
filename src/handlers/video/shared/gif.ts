import { CanvasSink } from 'mediabunny';
import { LIMITS } from '../../../config/limits';
import { ConversionError } from '../../../core/errors';
import type {
  ConvertInput,
  ConvertOptions,
  ConvertResult,
  ProgressCallback,
} from '../../../core/types';
import { fitDimensions } from '../../image/shared/resize';
import { inspectMedia, openInput } from './inspect';
import { codecLabel } from './plan';

export const DEFAULT_GIF_FPS = 12;

/**
 * Video → animated GIF: frames are decoded through WebCodecs (mediabunny's CanvasSink handles
 * rotation and scaling), quantised to 256 colours per frame with gifenc, and capped in length
 * and width because GIFs balloon quickly (handoff §5).
 */
export async function videoToGif(
  input: ConvertInput,
  options: ConvertOptions,
  onProgress: ProgressCallback
): Promise<ConvertResult> {
  onProgress({ phase: 'decoding', ratio: Number.NaN });
  const mbInput = await openInput(input.blob);
  const track = await mbInput.getPrimaryVideoTrack();
  if (!track)
    throw new ConversionError('decode-failed', 'This file has no video track to turn into a GIF.');
  const info = await inspectMedia(mbInput);
  const video = info.video;
  if (!video || !video.canDecode) {
    throw new ConversionError(
      'unsupported-here',
      `This browser cannot decode ${codecLabel(video?.codec ?? null)} video, so it cannot make a GIF from this file.`
    );
  }

  const warnings: string[] = [];
  const fps = Math.min(30, Math.max(1, Math.round(options.gifFps ?? DEFAULT_GIF_FPS)));
  const start = Math.min(Math.max(0, options.trim?.start ?? 0), info.duration);
  let end = Math.min(options.trim?.end ?? info.duration, info.duration);
  if (end <= start)
    throw new ConversionError('unsupported-here', 'The trim end must be after the trim start.');
  if (end - start > LIMITS.gifMaxSeconds) {
    end = start + LIMITS.gifMaxSeconds;
    warnings.push(
      `GIFs are capped at ${LIMITS.gifMaxSeconds} seconds here; the clip was cut at ${end.toFixed(1)} s. Use the trim options to choose another range.`
    );
  }

  const swap = video.rotation === 90 || video.rotation === 270;
  const shown = swap
    ? { width: video.height, height: video.width }
    : { width: video.width, height: video.height };
  const { width, height } = fitDimensions(shown.width, shown.height, {
    maxWidth: Math.min(LIMITS.gifMaxWidth, options.resize?.maxWidth ?? LIMITS.gifMaxWidth),
    ...(options.resize?.maxHeight !== undefined ? { maxHeight: options.resize.maxHeight } : {}),
    ...(options.resize?.scale !== undefined ? { scale: options.resize.scale } : {}),
  });
  if (width < shown.width)
    warnings.push(
      `Scaled down to ${width}×${height}; GIFs get very large above ${LIMITS.gifMaxWidth} px wide.`
    );

  const { GIFEncoder, applyPalette, quantize } = await import('gifenc');
  const sink = new CanvasSink(track, { width, height, fit: 'contain', poolSize: 2 });
  const timestamps: number[] = [];
  for (let t = start; t < end; t += 1 / fps) timestamps.push(t);
  const delay = Math.round(1000 / fps);

  const gif = GIFEncoder();
  let frames = 0;
  for await (const wrapped of sink.canvasesAtTimestamps(timestamps)) {
    if (!wrapped) continue;
    const canvas = wrapped.canvas as OffscreenCanvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new ConversionError('decode-failed', 'Could not read decoded frames.');
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const palette = quantize(rgba, 256, { format: 'rgb565' });
    const index = applyPalette(rgba, palette, 'rgb565');
    gif.writeFrame(index, width, height, { palette, delay, repeat: 0 });
    frames += 1;
    onProgress({ phase: 'encoding', ratio: frames / timestamps.length });
  }
  if (frames === 0)
    throw new ConversionError('decode-failed', 'No frames could be decoded from this video.');
  gif.finish();

  const bytes = gif.bytes();
  return {
    blob: new Blob(
      [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
      { type: 'image/gif' }
    ),
    mime: 'image/gif',
    warnings,
    dimensions: { width, height },
    duration: frames / fps,
  };
}
