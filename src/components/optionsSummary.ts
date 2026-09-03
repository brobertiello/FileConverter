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
]);
export const VIDEO_INPUTS: ReadonlySet<string> = VIDEO_TARGETS;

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
  if (video) {
    if (options.videoCodec) parts.push(CODEC_SHORT_LABELS[options.videoCodec]);
    if (options.videoBitrateKbps) parts.push(`${options.videoBitrateKbps} kbps`);
    else if (options.quality !== undefined)
      parts.push(`Re-encode Q${Math.round(options.quality * 100)}`);
    if (options.frameRate) parts.push(`${options.frameRate} fps`);
  } else if (target && LOSSY_TARGETS.has(target)) {
    if (options.lossless) parts.push('Lossless');
    else if (options.quality !== undefined)
      parts.push(`Quality ${Math.round(options.quality * 100)}`);
  }
  if (target === 'image/gif' && options.gifFps) parts.push(`${options.gifFps} fps`);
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
  if (options.metadata === 'keep')
    parts.push(video ? 'Keep tags' : options.keepGps ? 'Keep EXIF + GPS' : 'Keep EXIF');
  if (options.icoSizes && options.icoSizes.length) {
    parts.push(`Sizes ${[...options.icoSizes].sort((a, b) => a - b).join('/')}`);
  }
  return parts.join(' · ');
}
