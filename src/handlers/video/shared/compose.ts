import {
  CanvasSource,
  Output,
  Quality,
  canEncodeVideo,
  type OutputFormat,
  type VideoCodec,
} from 'mediabunny';
import { LEGAL_GATES } from '../../../config/legal';
import { ConversionError } from '../../../core/errors';
import type { ConvertOptions, FramePreset, MimeType } from '../../../core/types';
import { containerSupport, outputFormatFor } from './convert';
import { createOutputSink, type OutputSink } from './output-target';
import { chooseVideoCodec, qualityLevel } from './plan';

/**
 * A video the app draws itself: frames painted onto an OffscreenCanvas and encoded through
 * WebCodecs into a container, with the codec chosen the same way a transcode would choose it.
 * Audio to video, animated images to video and image sequences all build on this; anything
 * that needs an audio track adds it to `output` before `start()`.
 */

export interface Composer {
  width: number;
  height: number;
  codec: VideoCodec;
  canvas: OffscreenCanvas;
  ctx: OffscreenCanvasRenderingContext2D;
  output: Output;
  format: OutputFormat;
  start(): Promise<void>;
  /** Encodes the canvas as it is now, shown from `timestamp` for `duration` seconds. */
  addFrame(timestamp: number, duration: number): Promise<void>;
  finish(mime: MimeType): Promise<Blob>;
  discard(): Promise<void>;
}

export const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Frame sizes for the presets, or null for "the picture's own size". */
export function presetSize(
  preset: FramePreset | undefined
): { width: number; height: number } | null {
  switch (preset) {
    case '1080p':
      return { width: 1920, height: 1080 };
    case '720p':
      return { width: 1280, height: 720 };
    case 'square':
      return { width: 1080, height: 1080 };
    case 'vertical':
      return { width: 1080, height: 1920 };
    default:
      return null;
  }
}

export async function createComposer(args: {
  output: MimeType;
  width: number;
  height: number;
  options: ConvertOptions;
  /** Size of the input, to decide whether the output streams to disk. */
  inputBytes: number;
  /** Nominal frame rate written into the track metadata; frames may still be irregular. */
  fps?: number;
}): Promise<Composer> {
  if (typeof OffscreenCanvas === 'undefined' || typeof VideoEncoder === 'undefined') {
    throw new ConversionError(
      'unsupported-here',
      'This browser cannot draw and encode video in the background.'
    );
  }
  const width = even(args.width);
  const height = even(args.height);
  const sink: OutputSink = await createOutputSink(args.inputBytes);
  try {
    const format = outputFormatFor(args.output, sink.streamed);
    const support = containerSupport(format);
    const encodable = new Set<VideoCodec>();
    for (const codec of support.video) {
      if (await canEncodeVideo(codec, { width, height }).catch(() => false)) encodable.add(codec);
    }
    const codec = chooseVideoCodec(
      args.output,
      args.options.videoCodec,
      support,
      { video: encodable, audio: new Set() },
      LEGAL_GATES
    );
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new ConversionError('encode-failed', 'Could not create a drawing context.');
    const bitrate =
      args.options.videoBitrateKbps !== undefined && args.options.videoBitrateKbps > 0
        ? Math.round(args.options.videoBitrateKbps * 1000)
        : new Quality(qualityLevel(args.options.quality));
    const source = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 5 });
    const output = new Output({ format, target: sink.target });
    output.addVideoTrack(source, args.fps !== undefined ? { frameRate: args.fps } : {});
    return {
      width,
      height,
      codec,
      canvas,
      ctx,
      output,
      format,
      start: () => output.start(),
      addFrame: (timestamp, duration) => source.add(timestamp, duration),
      async finish(mime) {
        await output.finalize();
        return sink.finish(mime);
      },
      async discard() {
        try {
          await output.cancel();
        } catch {
          // never started, or already finalised
        }
        await sink.discard();
      },
    };
  } catch (error) {
    await sink.discard();
    throw error;
  }
}
