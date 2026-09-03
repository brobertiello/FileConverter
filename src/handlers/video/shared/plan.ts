import type { AudioCodec, QualityLevel, VideoCodec } from 'mediabunny';
import { LEGAL_GATES, isGateOpen } from '../../../config/legal';
import { ConversionError } from '../../../core/errors';
import { labelForMime } from '../../../core/formats';
import type { ConvertOptions, LegalGate, MimeType, ResizeOptions } from '../../../core/types';
import { fitDimensions } from '../../image/shared/resize';
import type { AudioTrackInfo, MediaInfo, VideoTrackInfo } from './inspect';

/**
 * Pure planning for a container conversion: decides, per track, whether the encoded packets can
 * be copied as they are (a remux) or must be decoded and re-encoded, which codec to use, and at
 * what size and quality. Everything the user should know about ends up in `warnings`.
 * Nothing here touches the browser, so it is unit-tested against synthetic inputs.
 */

export interface ContainerSupport {
  video: ReadonlySet<VideoCodec>;
  audio: ReadonlySet<AudioCodec>;
  /** Whether the container can store a rotation flag instead of rotated pixels. */
  rotationMetadata: boolean;
}

export interface EncodableCodecs {
  video: ReadonlySet<VideoCodec>;
  audio: ReadonlySet<AudioCodec>;
}

export interface VideoTrackPlan {
  copy: boolean;
  codec: VideoCodec;
  width?: number;
  height?: number;
  quality?: QualityLevel;
  /** Bits per second; overrides `quality`. */
  bitrate?: number;
  frameRate?: number;
}

export type AudioTrackPlan =
  { copy: boolean; codec: AudioCodec } | { discard: true; reason: string };

export interface ConversionPlan {
  mode: 'remux' | 'transcode';
  video: VideoTrackPlan | null;
  audio: AudioTrackPlan[];
  warnings: string[];
}

/** Preference order per container; the first supported, gate-open, encodable codec wins. */
const VIDEO_PREFERENCE: Readonly<Record<string, readonly VideoCodec[]>> = {
  'video/mp4': ['avc', 'hevc', 'av1', 'vp9'],
  'video/quicktime': ['avc', 'hevc'],
  'video/webm': ['vp9', 'vp8', 'av1'],
  'video/x-matroska': ['avc', 'vp9', 'av1', 'hevc', 'vp8'],
};

const AUDIO_PREFERENCE: Readonly<Record<string, readonly AudioCodec[]>> = {
  'video/mp4': ['aac', 'opus', 'mp3'],
  'video/quicktime': ['aac', 'mp3', 'opus'],
  'video/webm': ['opus', 'vorbis'],
  'video/x-matroska': ['opus', 'aac', 'mp3', 'flac', 'pcm-s16'],
};

const GATED_CODECS: Partial<Record<string, LegalGate>> = { hevc: 'hevc-encode', aac: 'aac-encode' };

const CODEC_LABELS: Partial<Record<string, string>> = {
  avc: 'H.264',
  hevc: 'H.265',
  vp9: 'VP9',
  vp8: 'VP8',
  av1: 'AV1',
  prores: 'ProRes',
  aac: 'AAC',
  opus: 'Opus',
  mp3: 'MP3',
  vorbis: 'Vorbis',
  flac: 'FLAC',
  ac3: 'AC-3',
  eac3: 'E-AC-3',
  dts: 'DTS',
};

export function codecLabel(codec: string | null): string {
  if (!codec) return 'an unknown codec';
  return CODEC_LABELS[codec] ?? (codec.startsWith('pcm') ? 'PCM' : codec.toUpperCase());
}

export function qualityLevel(quality: number | undefined): QualityLevel {
  if (quality === undefined || !Number.isFinite(quality)) return 'high';
  if (quality <= 0.2) return 'very-low';
  if (quality <= 0.4) return 'low';
  if (quality <= 0.6) return 'medium';
  if (quality <= 0.85) return 'high';
  return 'very-high';
}

const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

/** The picture as the viewer sees it: the stored frame with the rotation flag applied. */
export function displaySize(video: VideoTrackInfo): { width: number; height: number } {
  const swap = video.rotation === 90 || video.rotation === 270;
  return swap
    ? { width: video.height, height: video.width }
    : { width: video.width, height: video.height };
}

/**
 * Output picture size when the user asked for a resize, else null. Computed in display space:
 * mediabunny applies the source rotation to the frames before resizing, so the size it receives
 * (and the size the viewer sees) is the rotated one.
 */
export function targetFrameSize(
  video: VideoTrackInfo,
  resize: ResizeOptions | undefined
): { width: number; height: number } | null {
  if (!resize) return null;
  const shown = displaySize(video);
  const fitted = fitDimensions(shown.width, shown.height, resize);
  const width = even(fitted.width);
  const height = even(fitted.height);
  if (width === even(shown.width) && height === even(shown.height)) return null;
  return { width, height };
}

export function chooseVideoCodec(
  output: MimeType,
  requested: VideoCodec | undefined,
  support: ContainerSupport,
  encodable: EncodableCodecs,
  gates: Readonly<Record<LegalGate, boolean>>
): VideoCodec {
  const label = labelForMime(output);
  if (requested) {
    if (!support.video.has(requested)) {
      throw new ConversionError(
        'unsupported-here',
        `${label} cannot hold ${codecLabel(requested)} video. Pick a different codec or container.`
      );
    }
    if (!isGateOpen(GATED_CODECS[requested], gates)) {
      throw new ConversionError(
        'legal-gate-closed',
        `${codecLabel(requested)} encoding is switched off in this build.`
      );
    }
    if (!encodable.video.has(requested)) {
      throw new ConversionError(
        'unsupported-here',
        `This browser cannot encode ${codecLabel(requested)} video.`
      );
    }
    return requested;
  }
  const candidates = VIDEO_PREFERENCE[output] ?? [];
  const codec = candidates.find(
    (c) => support.video.has(c) && isGateOpen(GATED_CODECS[c], gates) && encodable.video.has(c)
  );
  if (!codec) {
    throw new ConversionError(
      'unsupported-here',
      `This browser has no video encoder that ${label} can hold, so the video cannot be re-encoded here.`
    );
  }
  return codec;
}

function planAudio(
  track: AudioTrackInfo,
  index: number,
  output: MimeType,
  support: ContainerSupport,
  encodable: EncodableCodecs,
  gates: Readonly<Record<LegalGate, boolean>>,
  warnings: string[]
): AudioTrackPlan {
  const label = labelForMime(output);
  const name = index === 0 ? 'The audio track' : `Audio track ${index + 1}`;
  if (!track.codec) {
    const reason = `${name} uses a codec this browser does not recognise and was dropped.`;
    warnings.push(reason);
    return { discard: true, reason };
  }
  if (support.audio.has(track.codec)) return { copy: true, codec: track.codec };
  if (!track.canDecode) {
    const reason = `${name} (${codecLabel(track.codec)}) cannot be stored in ${label} and this browser cannot decode it for re-encoding, so it was dropped.`;
    warnings.push(reason);
    return { discard: true, reason };
  }
  const codec = (AUDIO_PREFERENCE[output] ?? []).find(
    (c) => support.audio.has(c) && isGateOpen(GATED_CODECS[c], gates) && encodable.audio.has(c)
  );
  if (!codec) {
    const reason = `${name} (${codecLabel(track.codec)}) cannot be stored in ${label} and this browser has no audio encoder ${label} accepts, so it was dropped.`;
    warnings.push(reason);
    return { discard: true, reason };
  }
  warnings.push(
    `${name} was re-encoded from ${codecLabel(track.codec)} to ${codecLabel(codec)} because ${label} cannot hold ${codecLabel(track.codec)}.`
  );
  return { copy: false, codec };
}

export function planConversion(
  info: MediaInfo,
  output: MimeType,
  options: ConvertOptions,
  support: ContainerSupport,
  encodable: EncodableCodecs,
  gates: Readonly<Record<LegalGate, boolean>> = LEGAL_GATES
): ConversionPlan {
  const warnings: string[] = [];
  const label = labelForMime(output);
  if (!info.video && info.audio.length === 0) {
    throw new ConversionError('decode-failed', 'No audio or video tracks were found in this file.');
  }

  let video: VideoTrackPlan | null = null;
  if (info.video) {
    const source = info.video;
    if (!source.codec) {
      throw new ConversionError(
        'unsupported-here',
        'The video track uses a codec this browser does not recognise.'
      );
    }
    const size = targetFrameSize(source, options.resize);
    const wantsChange =
      (options.videoCodec !== undefined && options.videoCodec !== source.codec) ||
      options.quality !== undefined ||
      options.videoBitrateKbps !== undefined ||
      options.frameRate !== undefined ||
      size !== null;
    const bakeRotation = source.rotation !== 0 && !support.rotationMetadata;

    if (!wantsChange && !bakeRotation && support.video.has(source.codec)) {
      video = { copy: true, codec: source.codec };
    } else {
      if (!source.canDecode) {
        throw new ConversionError(
          'unsupported-here',
          `This browser cannot decode ${codecLabel(source.codec)} video, so it cannot re-encode this file. A container that can hold ${codecLabel(source.codec)} as-is (like MP4 or MKV) would not need re-encoding.`
        );
      }
      const codec = chooseVideoCodec(output, options.videoCodec, support, encodable, gates);
      if (!wantsChange && !bakeRotation) {
        warnings.push(
          `${label} cannot hold ${codecLabel(source.codec)} video, so it was re-encoded as ${codecLabel(codec)}.`
        );
      }
      if (bakeRotation) {
        warnings.push(
          `${label} has no rotation flag, so the ${source.rotation}° rotation was baked into the frames, which required re-encoding.`
        );
      }
      video = { copy: false, codec };
      if (size) {
        video.width = size.width;
        video.height = size.height;
      }
      if (options.videoBitrateKbps !== undefined && options.videoBitrateKbps > 0) {
        video.bitrate = Math.round(options.videoBitrateKbps * 1000);
      } else {
        video.quality = qualityLevel(options.quality);
      }
      if (options.frameRate !== undefined && options.frameRate > 0)
        video.frameRate = options.frameRate;
    }
  }

  const audio = info.audio.map((track, i) =>
    planAudio(track, i, output, support, encodable, gates, warnings)
  );
  const remux =
    (video === null || video.copy) && audio.every((a) => ('discard' in a ? true : a.copy));
  return { mode: remux ? 'remux' : 'transcode', video, audio, warnings };
}
