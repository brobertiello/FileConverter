import { LEGAL_GATES, isGateOpen } from '../../config/legal';
import { LIMITS } from '../../config/limits';
import { ConversionError } from '../../core/errors';
import { formatForMime, labelForMime } from '../../core/formats';
import type { ConvertOptions, LegalGate, MimeType } from '../../core/types';

/**
 * Pure builder for the ffmpeg command line. ffmpeg.wasm is the last resort, so every output
 * here is a plain re-encode with sensible defaults: the lighter handlers already handle stream
 * copies for the containers they understand.
 */

export interface FfmpegPlan {
  args: string[];
  outputName: string;
  /** Things the user should know before the result appears. */
  warnings: string[];
}

const VIDEO_CONTAINERS: ReadonlySet<string> = new Set([
  'video/mp4',
  'video/quicktime',
  'video/x-matroska',
  'video/webm',
  'video/x-msvideo',
]);
const AUDIO_CONTAINERS: ReadonlySet<string> = new Set([
  'audio/mpeg',
  'audio/wav',
  'audio/flac',
  'audio/mp4',
  'audio/aac',
  'audio/opus',
  'audio/ogg',
  'audio/aiff',
]);

const GATED: Partial<Record<string, LegalGate>> = { hevc: 'hevc-encode', aac: 'aac-encode' };

/** x264/x265 CRF from the 0..1 quality: 30 (small) … 17 (near transparent); 23 when unset. */
export function crfFor(
  quality: number | undefined,
  range: [worst: number, best: number] = [30, 17]
): number {
  if (quality === undefined || !Number.isFinite(quality))
    return Math.round((range[0] + range[1]) / 2 + 0.5);
  const q = Math.min(1, Math.max(0, quality));
  return Math.round(range[0] - q * (range[0] - range[1]));
}

function even(expr: string): string {
  return `trunc(${expr}/2)*2`;
}

/** A scale filter from the resize options, in ffmpeg expressions (source size is unknown here). */
export function scaleFilter(options: ConvertOptions): string | null {
  const resize = options.resize;
  if (!resize) return null;
  const parts: string[] = [];
  if (resize.scale !== undefined && resize.scale > 0 && resize.scale < 1) {
    parts.push(`scale=${even(`iw*${resize.scale}`)}:${even(`ih*${resize.scale}`)}`);
  }
  if (resize.maxWidth !== undefined || resize.maxHeight !== undefined) {
    const w = resize.maxWidth !== undefined ? `min(iw\\,${Math.round(resize.maxWidth)})` : 'iw';
    const h = resize.maxHeight !== undefined ? `min(ih\\,${Math.round(resize.maxHeight)})` : 'ih';
    parts.push(
      `scale=${w}:${h}:force_original_aspect_ratio=decrease`,
      `scale=${even('iw')}:${even('ih')}`
    );
  }
  return parts.length ? parts.join(',') : null;
}

function trimArgs(
  options: ConvertOptions,
  capSeconds?: number
): { args: string[]; warnings: string[] } {
  const args: string[] = [];
  const warnings: string[] = [];
  const start =
    options.trim?.start !== undefined && options.trim.start > 0 ? options.trim.start : 0;
  let end = options.trim?.end !== undefined && options.trim.end > 0 ? options.trim.end : undefined;
  if (end !== undefined && end <= start) {
    throw new ConversionError('unsupported-here', 'The trim end must be after the trim start.');
  }
  if (capSeconds !== undefined && (end === undefined || end - start > capSeconds)) {
    end = start + capSeconds;
    warnings.push(
      `GIFs are capped at ${capSeconds} seconds here; use the trim options to choose another range.`
    );
  }
  if (start > 0) args.push('-ss', String(start));
  if (end !== undefined) args.push('-t', String(end - start));
  return { args, warnings };
}

function audioCodecArgs(
  output: MimeType,
  options: ConvertOptions,
  gates: Readonly<Record<LegalGate, boolean>>
): string[] {
  const kbps =
    options.bitrateKbps !== undefined && options.bitrateKbps > 0
      ? Math.round(options.bitrateKbps)
      : undefined;
  const bitrate = (fallback: number) => ['-b:a', `${kbps ?? fallback}k`];
  const pcm = (le: boolean) =>
    options.pcmFormat === 's24'
      ? le
        ? 'pcm_s24le'
        : 'pcm_s24be'
      : options.pcmFormat === 'f32'
        ? le
          ? 'pcm_f32le'
          : 'pcm_f32be'
        : le
          ? 'pcm_s16le'
          : 'pcm_s16be';
  const aac = () => {
    if (!isGateOpen(GATED.aac, gates)) {
      throw new ConversionError('legal-gate-closed', 'AAC encoding is switched off in this build.');
    }
    return ['-c:a', 'aac', ...bitrate(192)];
  };
  switch (output) {
    case 'audio/mpeg':
      return ['-c:a', 'libmp3lame', ...bitrate(192)];
    case 'audio/wav':
      return ['-c:a', pcm(true)];
    case 'audio/aiff':
      return ['-c:a', pcm(false)];
    case 'audio/flac':
      return ['-c:a', 'flac'];
    case 'audio/mp4':
      return [...aac(), '-movflags', '+faststart'];
    case 'audio/aac':
      return [...aac(), '-f', 'adts'];
    case 'audio/opus':
      return ['-c:a', 'libopus', ...bitrate(128)];
    case 'audio/ogg': {
      if (kbps) return ['-c:a', 'libvorbis', '-b:a', `${kbps}k`];
      const q =
        options.quality === undefined
          ? 5
          : Math.round(Math.min(1, Math.max(0, options.quality)) * 10);
      return ['-c:a', 'libvorbis', '-q:a', String(q)];
    }
    case 'video/mp4':
    case 'video/quicktime':
    case 'video/x-matroska':
      return [...aac()];
    case 'video/webm':
      return ['-c:a', 'libopus', ...bitrate(128)];
    case 'video/x-msvideo':
      return ['-c:a', 'libmp3lame', ...bitrate(192)];
    default:
      return [];
  }
}

function videoCodecArgs(
  output: MimeType,
  options: ConvertOptions,
  gates: Readonly<Record<LegalGate, boolean>>,
  warnings: string[]
): string[] {
  const codec = options.videoCodec;
  const kbps =
    options.videoBitrateKbps !== undefined && options.videoBitrateKbps > 0
      ? Math.round(options.videoBitrateKbps)
      : undefined;
  const rate = (): string[] => (kbps ? ['-b:v', `${kbps}k`] : []);
  const x264 = () => [
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    ...(kbps ? rate() : ['-crf', String(crfFor(options.quality))]),
    '-pix_fmt',
    'yuv420p',
  ];
  const x265 = () => {
    if (!isGateOpen(GATED.hevc, gates)) {
      throw new ConversionError(
        'legal-gate-closed',
        'H.265 encoding is switched off in this build.'
      );
    }
    return [
      '-c:v',
      'libx265',
      '-preset',
      'fast',
      ...(kbps ? rate() : ['-crf', String(crfFor(options.quality, [32, 20]))]),
      '-tag:v',
      'hvc1',
      '-pix_fmt',
      'yuv420p',
    ];
  };
  const vp8 = () => [
    '-c:v',
    'libvpx',
    ...(kbps ? rate() : ['-crf', String(crfFor(options.quality, [45, 24])), '-b:v', '0']),
    '-deadline',
    'good',
    '-cpu-used',
    '4',
    '-pix_fmt',
    'yuv420p',
  ];
  // libvpx's VP9 encoder crashes (realtime) or hangs (good) in this wasm build; VP8 works.
  const vp9 = (): never => {
    throw new ConversionError(
      'unsupported-here',
      'VP9 is not available in the fallback converter; pick VP8 for WebM, or H.264.'
    );
  };
  if (codec === 'av1') {
    throw new ConversionError(
      'unsupported-here',
      'AV1 encoding is far too slow in the fallback converter; pick H.264 or VP9.'
    );
  }
  switch (output) {
    case 'video/mp4':
    case 'video/quicktime':
      return codec === 'hevc' ? x265() : codec === 'vp9' ? vp9() : x264();
    case 'video/x-matroska':
      return codec === 'hevc' ? x265() : codec === 'vp9' ? vp9() : codec === 'vp8' ? vp8() : x264();
    case 'video/webm':
      if (codec === 'vp9') return vp9();
      if (codec === undefined) {
        warnings.push('WebM was encoded as VP8: the fallback converter cannot encode VP9.');
      }
      return vp8();
    case 'video/x-msvideo':
      // Legacy-player friendly by default; an explicit codec choice is still honoured.
      if (codec === 'avc') return x264();
      if (codec === 'hevc') return x265();
      if (codec === 'vp9') return vp9();
      if (codec === 'vp8') return vp8();
      return [
        '-c:v',
        'mpeg4',
        '-q:v',
        String(Math.round(2 + (1 - (options.quality ?? 0.7)) * 8)),
        '-vtag',
        'xvid',
      ];
    default:
      return [];
  }
}

export function buildFfmpegArgs(
  inputName: string,
  output: MimeType,
  options: ConvertOptions,
  gates: Readonly<Record<LegalGate, boolean>> = LEGAL_GATES,
  /**
   * Decoder and encoder thread cap. The multithreaded core deadlocks when ffmpeg asks for more
   * pthreads than its fixed pool of 32 holds, so the handler passes a small budget.
   */
  threads?: number
): FfmpegPlan {
  const format = formatForMime(output);
  if (!format) throw new ConversionError('no-handler', `Unknown output format ${output}.`);
  const outputName = `output.${format.extensions[0]}`;
  const warnings: string[] = [];
  const threadArgs =
    threads !== undefined ? ['-threads', String(Math.max(1, Math.round(threads)))] : [];
  const args: string[] = ['-hide_banner', '-nostdin', '-y', ...threadArgs, '-i', inputName];

  if (output === 'image/gif') {
    const trim = trimArgs(options, LIMITS.gifMaxSeconds);
    warnings.push(...trim.warnings);
    const fps = Math.min(30, Math.max(1, Math.round(options.gifFps ?? 12)));
    const width = Math.min(LIMITS.gifMaxWidth, options.resize?.maxWidth ?? LIMITS.gifMaxWidth);
    args.push(
      ...trim.args,
      '-an',
      '-vf',
      `fps=${fps},scale=min(iw\\,${width}):-2:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
      '-loop',
      '0',
      ...threadArgs,
      outputName
    );
    return { args, outputName, warnings };
  }

  const trim = trimArgs(options);
  args.push(...trim.args);
  const metadata: string[] = [
    '-map_metadata',
    options.metadata === 'keep' || (AUDIO_CONTAINERS.has(output) && options.metadata !== 'strip')
      ? '0'
      : '-1',
  ];

  if (VIDEO_CONTAINERS.has(output)) {
    const filters: string[] = [];
    const scale = scaleFilter(options);
    if (scale) filters.push(scale);
    args.push('-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn', ...metadata);
    args.push(...videoCodecArgs(output, options, gates, warnings));
    if (filters.length) args.push('-vf', filters.join(','));
    if (options.frameRate !== undefined && options.frameRate > 0)
      args.push('-r', String(options.frameRate));
    args.push(...audioCodecArgs(output, options, gates));
    if (output === 'video/mp4' || output === 'video/quicktime')
      args.push('-movflags', '+faststart');
    // libvpx crashes ("memory access out of bounds") when threaded in this wasm build.
    const vpx =
      output === 'video/webm' || options.videoCodec === 'vp9' || options.videoCodec === 'vp8';
    args.push(...(vpx ? ['-threads', '1'] : threadArgs), outputName);
    return { args, outputName, warnings };
  }

  if (AUDIO_CONTAINERS.has(output)) {
    args.push('-map', '0:a:0', '-vn', '-sn', '-dn', ...metadata);
    args.push(...audioCodecArgs(output, options, gates));
    if (options.sampleRate !== undefined && options.sampleRate > 0)
      args.push('-ar', String(Math.round(options.sampleRate)));
    if (options.channels !== undefined) args.push('-ac', String(options.channels));
    if (options.metadata !== 'strip')
      warnings.push('Album art is not carried over by the fallback converter.');
    args.push(...threadArgs, outputName);
    return { args, outputName, warnings };
  }

  throw new ConversionError(
    'no-handler',
    `The fallback converter cannot write ${labelForMime(output)}.`
  );
}
