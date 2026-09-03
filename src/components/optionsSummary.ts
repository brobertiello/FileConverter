import { formatClock } from '../core/time';
import type { ConvertOptions, LegalGate, VideoCodecChoice } from '../core/types';
import type { Job } from '../store/jobs';

export const LOSSY_TARGETS: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/webp',
  'image/avif',
]);
export const VIDEO_TARGETS: ReadonlySet<string> = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-matroska',
  'video/x-msvideo',
]);
/** Every video container the app reads, including the legacy ones only ffmpeg opens. */
export const VIDEO_INPUTS: ReadonlySet<string> = new Set([
  ...VIDEO_TARGETS,
  'video/x-ms-asf',
  'video/x-flv',
  'video/mpeg',
  'video/3gpp',
  'video/ogg',
]);
export const AUDIO_TARGET_SET: ReadonlySet<string> = new Set([
  'audio/mpeg',
  'audio/wav',
  'audio/flac',
  'audio/mp4',
  'audio/aac',
  'audio/opus',
  'audio/ogg',
  'audio/aiff',
]);
export const LOSSY_AUDIO_TARGETS: ReadonlySet<string> = new Set([
  'audio/mpeg',
  'audio/mp4',
  'audio/aac',
  'audio/opus',
  'audio/ogg',
]);
export const PCM_TARGETS: ReadonlySet<string> = new Set(['audio/wav', 'audio/aiff']);

/** Bitrate choices per lossy audio target, in kbps. */
export const AUDIO_BITRATES: Readonly<Record<string, readonly number[]>> = {
  'audio/mpeg': [96, 128, 160, 192, 256, 320],
  'audio/mp4': [96, 128, 160, 192, 256],
  'audio/aac': [96, 128, 160, 192, 256],
  'audio/ogg': [96, 128, 160, 192, 256],
  'audio/opus': [48, 64, 96, 128, 160, 192],
};
export const AUDIO_DEFAULT_BITRATE: Readonly<Record<string, number>> = {
  'audio/mpeg': 192,
  'audio/mp4': 192,
  'audio/aac': 192,
  'audio/opus': 128,
  'audio/ogg': 160,
};
export const SAMPLE_RATES = [48000, 44100, 32000, 22050, 16000, 8000] as const;

export interface CodecChoice {
  value: VideoCodecChoice;
  label: string;
  gate?: LegalGate;
}

/** Codec choices per container, in the order the planner would also prefer them. */
export const VIDEO_CODEC_CHOICES: Readonly<Record<string, readonly CodecChoice[]>> = {
  'video/mp4': [
    { value: 'avc', label: 'H.264 (plays everywhere)' },
    { value: 'hevc', label: 'H.265 / HEVC', gate: 'hevc-encode' },
    { value: 'av1', label: 'AV1 (smallest, newer players)' },
    { value: 'vp9', label: 'VP9' },
  ],
  'video/quicktime': [
    { value: 'avc', label: 'H.264' },
    { value: 'hevc', label: 'H.265 / HEVC', gate: 'hevc-encode' },
  ],
  'video/webm': [
    { value: 'vp9', label: 'VP9' },
    { value: 'vp8', label: 'VP8' },
    { value: 'av1', label: 'AV1' },
  ],
  'video/x-matroska': [
    { value: 'avc', label: 'H.264' },
    { value: 'vp9', label: 'VP9' },
    { value: 'av1', label: 'AV1' },
    { value: 'hevc', label: 'H.265 / HEVC', gate: 'hevc-encode' },
    { value: 'vp8', label: 'VP8' },
  ],
};

export const CODEC_SHORT_LABELS: Readonly<Record<VideoCodecChoice, string>> = {
  avc: 'H.264',
  hevc: 'H.265',
  vp9: 'VP9',
  vp8: 'VP8',
  av1: 'AV1',
};

export type ResizeMode = 'none' | 'fit' | 'scale';

export function resizeMode(options: ConvertOptions): ResizeMode {
  if (options.resize?.scale !== undefined) return 'scale';
  if (options.resize?.maxWidth !== undefined || options.resize?.maxHeight !== undefined)
    return 'fit';
  return 'none';
}

/** True when any option forces a video re-encode instead of a stream copy. */
export function forcesReencode(options: ConvertOptions): boolean {
  return (
    options.quality !== undefined ||
    options.videoBitrateKbps !== undefined ||
    options.frameRate !== undefined ||
    resizeMode(options) !== 'none'
  );
}

/** Drops keys whose value is `undefined`, so patches can "unset" options under exactOptionalPropertyTypes. */
export function compact<T extends object>(value: {
  [K in keyof T]?: T[K] | undefined;
}): Partial<T> {
  const out: Partial<T> = {};
  for (const key of Object.keys(value) as Array<keyof T>) {
    const v = value[key];
    if (v !== undefined) out[key] = v as T[keyof T];
  }
  return out;
}

export function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const whole = Math.round(seconds);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** One-line description of the non-default options, for the collapsed card. */
export function summarizeOptions(job: Job): string {
  const { options, target } = job;
  const parts: string[] = [];
  const video = target !== null && VIDEO_TARGETS.has(target);
  const audio = target !== null && AUDIO_TARGET_SET.has(target);
  if (video) {
    if (options.videoCodec) parts.push(CODEC_SHORT_LABELS[options.videoCodec]);
    if (options.videoBitrateKbps) parts.push(`${options.videoBitrateKbps} kbps`);
    else if (options.quality !== undefined)
      parts.push(`Re-encode Q${Math.round(options.quality * 100)}`);
    if (options.frameRate) parts.push(`${options.frameRate} fps`);
  } else if (audio) {
    if (options.bitrateKbps) parts.push(`${options.bitrateKbps} kbps`);
    if (options.sampleRate) parts.push(`${options.sampleRate / 1000} kHz`);
    if (options.channels) parts.push(options.channels === 1 ? 'Mono' : 'Stereo');
    if (options.pcmFormat)
      parts.push(
        options.pcmFormat === 'f32'
          ? '32-bit float'
          : options.pcmFormat === 's24'
            ? '24-bit'
            : '16-bit'
      );
  } else if (target && LOSSY_TARGETS.has(target)) {
    if (options.lossless) parts.push('Lossless');
    else if (options.quality !== undefined)
      parts.push(`Quality ${Math.round(options.quality * 100)}`);
  }
  if (target === 'image/gif' && options.gifFps) parts.push(`${options.gifFps} fps`);
  if (options.repeat !== undefined && options.repeat > 1) parts.push(`Plays ×${options.repeat}`);
  if (options.minSeconds) parts.push(`At least ${options.minSeconds} s`);
  const input = job.detection?.mime ?? null;
  if (video && input?.startsWith('audio/')) {
    if (options.stillSource === 'color') parts.push('Colour');
    else if (options.stillSource === 'image' || job.attachment) parts.push('Own picture');
    if (options.stillFit === 'cover') parts.push('Fill');
    else if (options.stillFit === 'blur') parts.push('Blur fill');
    if (options.framePreset && options.framePreset !== 'source') parts.push(options.framePreset);
    if (options.titleOverlay) parts.push('Title');
  }
  const frameGrab =
    target !== null &&
    target.startsWith('image/') &&
    target !== 'image/gif' &&
    input !== null &&
    VIDEO_INPUTS.has(input);
  if (frameGrab) {
    if (options.frameMode === 'sheet') parts.push(`Sheet of ${options.sheet?.count ?? 12}`);
    else if (options.frameTime !== undefined)
      parts.push(`Frame at ${formatClock(options.frameTime)}`);
  }
  if (job.parts) {
    const seq = options.sequence ?? {};
    parts.push(
      seq.mode === 'slideshow'
        ? `Slideshow ${seq.secondsPerImage ?? 3} s each${seq.crossfade ? ', dissolve' : ''}`
        : `Timelapse ${seq.fps ?? 12} fps`
    );
    if (seq.order === 'captured') parts.push('By capture time');
    else if (seq.order === 'added') parts.push('As added');
    if (seq.fit === 'cover') parts.push('Fill');
    if (options.framePreset && options.framePreset !== 'source') parts.push(options.framePreset);
  }
  if (input?.startsWith('audio/') && target !== null && target.startsWith('image/')) {
    parts.push(
      `${options.audioImage === 'spectrogram' ? 'Spectrogram' : 'Waveform'} ${options.imageSize?.width ?? 1600}×${options.imageSize?.height ?? 400}`
    );
    if (options.waveform?.style && options.audioImage !== 'spectrogram')
      parts.push(options.waveform.style);
  }
  if (options.effort && options.effort !== 'balanced')
    parts.push(options.effort === 'fast' ? 'Fast' : 'Thorough');
  const mode = resizeMode(options);
  if (mode === 'scale') parts.push(`Scale ${Math.round((options.resize?.scale ?? 1) * 100)}%`);
  if (mode === 'fit')
    parts.push(`Fit ${options.resize?.maxWidth ?? '∞'}×${options.resize?.maxHeight ?? '∞'}`);
  if (options.rasterWidth) parts.push(`${options.rasterWidth} px wide`);
  if (options.trim && (options.trim.start !== undefined || options.trim.end !== undefined)) {
    parts.push(
      `Trim ${options.trim.start ?? 0}s–${options.trim.end !== undefined ? `${options.trim.end}s` : 'end'}`
    );
  }
  if (audio) {
    if (options.metadata === 'strip') parts.push('Strip tags');
    else if (options.keepArtwork === false) parts.push('Drop artwork');
  } else if (options.metadata === 'keep') {
    parts.push(video ? 'Keep tags' : options.keepGps ? 'Keep EXIF + GPS' : 'Keep EXIF');
  }
  if (!audio && !video && options.keepIcc === false) parts.push('Drop colour profile');
  if (options.icoSizes && options.icoSizes.length) {
    parts.push(`Sizes ${[...options.icoSizes].sort((a, b) => a - b).join('/')}`);
  }
  return parts.join(' · ');
}
