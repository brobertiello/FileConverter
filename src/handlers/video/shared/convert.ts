import {
  AUDIO_CODECS,
  Conversion,
  MkvOutputFormat,
  MovOutputFormat,
  Mp4OutputFormat,
  Output,
  Quality,
  VIDEO_CODECS,
  WebMOutputFormat,
  canEncodeAudio,
  canEncodeVideo,
  type AudioCodec,
  type ConversionAudioOptions,
  type ConversionVideoOptions,
  type DiscardedTrack,
  type OutputFormat,
  type VideoCodec,
} from 'mediabunny';
import { ConversionError } from '../../../core/errors';
import { labelForMime } from '../../../core/formats';
import type {
  ConvertInput,
  ConvertOptions,
  ConvertResult,
  MimeType,
  ProgressCallback,
} from '../../../core/types';
import { inspectMedia, openInput, type MediaInfo } from './inspect';
import { createOutputSink } from './output-target';
import {
  codecLabel,
  displaySize,
  planConversion,
  type ContainerSupport,
  type EncodableCodecs,
} from './plan';

const VIDEO_SET: ReadonlySet<string> = new Set(VIDEO_CODECS);
const AUDIO_SET: ReadonlySet<string> = new Set(AUDIO_CODECS);

export function outputFormatFor(mime: MimeType, streamed: boolean): OutputFormat {
  // Fast start needs the whole file in memory; when streaming to disk the index goes at the end.
  const fastStart = streamed ? false : 'in-memory';
  switch (mime) {
    case 'video/mp4':
      return new Mp4OutputFormat({ fastStart });
    case 'video/quicktime':
      return new MovOutputFormat({ fastStart });
    case 'video/webm':
      return new WebMOutputFormat();
    case 'video/x-matroska':
      return new MkvOutputFormat();
    default:
      throw new ConversionError('no-handler', `No muxer for ${labelForMime(mime)}.`);
  }
}

export function containerSupport(format: OutputFormat): ContainerSupport {
  const codecs = format.getSupportedCodecs();
  return {
    video: new Set(codecs.filter((c): c is VideoCodec => VIDEO_SET.has(c))),
    audio: new Set(codecs.filter((c): c is AudioCodec => AUDIO_SET.has(c))),
    rotationMetadata: format.supportsVideoRotationMetadata,
  };
}

/** Runtime encoder probes for exactly the codecs the container could hold (handoff §3.5). */
export async function encodableCodecs(
  support: ContainerSupport,
  info: MediaInfo
): Promise<EncodableCodecs> {
  const width = info.video?.width ?? 1280;
  const height = info.video?.height ?? 720;
  const video = new Set<VideoCodec>();
  for (const codec of support.video) {
    if (await canEncodeVideo(codec, { width, height }).catch(() => false)) video.add(codec);
  }
  const audio = new Set<AudioCodec>();
  const sample = info.audio[0];
  for (const codec of support.audio) {
    const ok = await canEncodeAudio(codec, {
      numberOfChannels: sample?.channels ?? 2,
      sampleRate: sample?.sampleRate ?? 48000,
    }).catch(() => false);
    if (ok) audio.add(codec);
  }
  return { video, audio };
}

export function describeDiscard(d: DiscardedTrack): string | null {
  const kind = d.track.isVideoTrack() ? 'video' : d.track.isAudioTrack() ? 'audio' : 'subtitle';
  switch (d.reason) {
    case 'discarded_by_user':
      return null; // already explained by the plan
    case 'max_track_count_reached':
    case 'max_track_count_of_type_reached':
      return `An extra ${kind} track was dropped: the target container cannot hold more tracks of that kind.`;
    case 'unknown_source_codec':
      return `A ${kind} track with an unrecognised codec was dropped.`;
    case 'undecodable_source_codec':
      return `A ${kind} track was dropped because this browser cannot decode its codec.`;
    case 'no_encodable_target_codec':
      return `A ${kind} track was dropped because this browser has no encoder the target container accepts.`;
    default:
      return `A ${kind} track was dropped.`;
  }
}

export type ExpectedMode = 'remux' | 'any';

/**
 * Container-to-container conversion through mediabunny's Conversion API: copies packets where
 * the plan allows it and re-encodes through WebCodecs where it does not. Output streams to OPFS
 * for large inputs so memory stays flat.
 */
export async function convertVideo(
  input: ConvertInput,
  output: MimeType,
  options: ConvertOptions,
  onProgress: ProgressCallback,
  expected: ExpectedMode
): Promise<ConvertResult> {
  onProgress({ phase: 'decoding', ratio: Number.NaN });
  const mbInput = await openInput(input.blob);
  const info = await inspectMedia(mbInput);
  const sink = await createOutputSink(input.blob.size);
  try {
    const format = outputFormatFor(output, sink.streamed);
    const support = containerSupport(format);
    const encodable = await encodableCodecs(support, info);
    const plan = planConversion(info, output, options, support, encodable);
    if (expected === 'remux' && plan.mode !== 'remux') {
      throw new ConversionError(
        'unsupported-here',
        'This file needs re-encoding, which the copy-only path does not do.'
      );
    }

    const warnings = [...plan.warnings];
    const video: ConversionVideoOptions | undefined = !plan.video
      ? undefined
      : plan.video.copy
        ? { forceTranscode: false }
        : {
            codec: plan.video.codec,
            forceTranscode: true,
            // The size already preserves the aspect ratio, so 'fill' just avoids letterbox bars.
            ...(plan.video.width !== undefined && plan.video.height !== undefined
              ? { width: plan.video.width, height: plan.video.height, fit: 'fill' as const }
              : {}),
            ...(plan.video.bitrate !== undefined
              ? { bitrate: plan.video.bitrate }
              : { quality: new Quality(plan.video.quality ?? 'high') }),
            ...(plan.video.frameRate !== undefined ? { frameRate: plan.video.frameRate } : {}),
          };

    const trim: { start?: number; end?: number } = {};
    if (options.trim?.start !== undefined && options.trim.start > 0)
      trim.start = options.trim.start;
    if (options.trim?.end !== undefined && options.trim.end > 0) trim.end = options.trim.end;
    if (trim.start !== undefined && trim.end !== undefined && trim.end <= trim.start) {
      throw new ConversionError('unsupported-here', 'The trim end must be after the trim start.');
    }

    const mbOutput = new Output({ format, target: sink.target });
    const conversion = await Conversion.init({
      input: mbInput,
      output: mbOutput,
      tracks: 'all',
      ...(video ? { video } : {}),
      audio: (_track, n): ConversionAudioOptions => {
        const audioPlan = plan.audio[n];
        if (!audioPlan || 'discard' in audioPlan) return { discard: true };
        return audioPlan.copy
          ? { forceTranscode: false }
          : { codec: audioPlan.codec, forceTranscode: true };
      },
      ...(Object.keys(trim).length ? { trim } : {}),
      // Metadata policy: container tags (title, artist, comments, ...) go unless the user keeps them.
      tags: (inputTags) => (options.metadata === 'keep' ? inputTags : {}),
    });
    for (const discarded of conversion.discardedTracks) {
      const note = describeDiscard(discarded);
      if (note && !warnings.includes(note)) warnings.push(note);
    }
    if (!conversion.isValid) {
      throw new ConversionError(
        'unsupported-here',
        `None of the tracks in this file can be written to ${labelForMime(output)} by this browser.`
      );
    }

    const phase = plan.mode === 'remux' ? 'muxing' : 'converting';
    conversion.onProgress = (progress) => onProgress({ phase, ratio: progress });
    await conversion.execute();
    onProgress({ phase: 'finalizing', ratio: 1 });

    const blob = await sink.finish(output);
    const duration = Math.max(0, (trim.end ?? info.duration) - (trim.start ?? 0));
    const result: ConvertResult = { blob, mime: output, warnings, duration };
    if (info.video) {
      // Resized outputs are planned in display space; everything else shows the source picture.
      result.dimensions =
        plan.video && !plan.video.copy && plan.video.width && plan.video.height
          ? { width: plan.video.width, height: plan.video.height }
          : displaySize(info.video);
      if (plan.video?.copy)
        warnings.unshift(`Streams copied without re-encoding (${codecLabel(plan.video.codec)}).`);
    }
    return result;
  } catch (error) {
    await sink.discard();
    throw error;
  }
}
