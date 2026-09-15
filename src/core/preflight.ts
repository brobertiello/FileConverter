import { LIMITS } from '../config/limits';
import { playCount } from '../handlers/image/shared/gif-walk';
import { fitDimensions } from '../handlers/image/shared/resize';
import { formatBytes } from './errors';
import { imageSeconds, transcodeSeconds, type Measurements } from './estimates';
import { codecLabel, type FileFacts, type ImageFacts, type MediaFacts } from './facts';
import { formatForMime, labelForMime } from './formats';
import type { ConvertOptions, HandlerStrategy, MimeType } from './types';

/**
 * What will happen to a file before anything happens to it: which engine the planner's first
 * choice really comes down to (a "stream copy" that cannot copy falls through to the next
 * engine at runtime, and this says so up front), how long it should take when there is a
 * measurement to go on, and every limit the handlers would only report after starting. Pure,
 * so the wording is unit-tested; the gates below mirror the handlers' own checks and a test
 * pins them to the same constants.
 */

export interface PreflightDevice {
  /** Approximate RAM in GB when the browser says (Chromium only). */
  memoryGb: number | null;
  mobile: boolean;
  isolated: boolean;
}

export interface PreflightInput {
  mime: MimeType;
  target: MimeType;
  options: ConvertOptions;
  /** What the probe found; null while it runs or when it could not read the file. */
  facts: FileFacts | null;
  /** Size of the input in bytes (every image of a sequence together). */
  bytes: number;
  /** For an image sequence: how many images it holds. */
  parts?: number | undefined;
  /** Strategies of the planner's candidates for the pair, best first. */
  strategies: readonly HandlerStrategy[];
  device: PreflightDevice;
  measured?: Measurements | null | undefined;
}

export type PreflightLevel = 'block' | 'warn' | 'note';

export interface PreflightItem {
  id: string;
  level: PreflightLevel;
  text: string;
  /** Two words for the status pill; blocks only. */
  pill?: string;
}

export type PlanMode = 'copy' | 'reencode' | 'draw';

export interface Preflight {
  /** The engine that will actually run, or null when nothing offers the pair. */
  engine: HandlerStrategy | null;
  mode: PlanMode;
  /** One line on how the conversion is done. */
  summary: string;
  /** Seconds it should take, when there is something to base that on. */
  estimate: number | null;
  items: PreflightItem[];
  /** True when a block is among the items: the conversion would fail, so it is not offered. */
  blocked: boolean;
}

const LEVEL_RANK: Record<PreflightLevel, number> = { block: 0, warn: 1, note: 2 };

/* Which codecs each container can hold, mirroring mediabunny's output formats. */
const ANY_VIDEO: readonly string[] = ['avc', 'hevc', 'vp9', 'av1', 'vp8'];
const PCM: readonly string[] = [
  'pcm-s16',
  'pcm-s16be',
  'pcm-s24',
  'pcm-s24be',
  'pcm-s32',
  'pcm-s32be',
  'pcm-f32',
  'pcm-f32be',
];
const ISOBMFF_AUDIO: readonly string[] = ['aac', 'opus', 'mp3', 'vorbis', 'flac', ...PCM];

export const VIDEO_HOLDS: Readonly<Record<string, readonly string[]>> = {
  'video/mp4': ANY_VIDEO,
  'video/quicktime': ANY_VIDEO,
  'video/x-matroska': ANY_VIDEO,
  'video/webm': ['vp8', 'vp9', 'av1'],
};

export const AUDIO_HOLDS: Readonly<Record<string, readonly string[]>> = {
  'video/mp4': ISOBMFF_AUDIO,
  'video/quicktime': ISOBMFF_AUDIO,
  'video/x-matroska': ISOBMFF_AUDIO,
  'video/webm': ['opus', 'vorbis'],
  'audio/mpeg': ['mp3'],
  'audio/wav': PCM,
  'audio/aiff': PCM,
  'audio/flac': ['flac'],
  'audio/mp4': ISOBMFF_AUDIO,
  'audio/aac': ['aac'],
  'audio/opus': ['opus'],
  'audio/ogg': ['vorbis', 'opus'],
};

/** Containers with a rotation flag; the others need the rotation baked in, which re-encodes. */
export const ROTATION_FLAG: ReadonlySet<string> = new Set(['video/mp4', 'video/quicktime']);

const LOSSY_AUDIO: ReadonlySet<string> = new Set(['mp3', 'aac', 'opus', 'vorbis', 'ac3', 'eac3']);

/** The audio codec a target implies when re-encoding (mirrors `targetCodec` in the audio plan). */
export function audioTargetCodec(target: MimeType, options: ConvertOptions): string | null {
  switch (target) {
    case 'audio/mpeg':
      return 'mp3';
    case 'audio/wav':
    case 'audio/aiff': {
      const format = options.pcmFormat ?? 's16';
      if (target === 'audio/aiff' && format === 'f32') return 'pcm-s24';
      return format === 's24' ? 'pcm-s24' : format === 'f32' ? 'pcm-f32' : 'pcm-s16';
    }
    case 'audio/flac':
      return 'flac';
    case 'audio/mp4':
    case 'audio/aac':
      return 'aac';
    case 'audio/opus':
      return 'opus';
    case 'audio/ogg':
      return 'vorbis';
    default:
      return null;
  }
}

const holds = (
  table: Readonly<Record<string, readonly string[]>>,
  container: string,
  codec: string
) => table[container]?.includes(codec) ?? false;

type AudioTrack = MediaFacts['audio'][number];

/** Whether an audio track can be copied into an audio target untouched (mirrors the audio plan). */
export function audioCopies(track: AudioTrack, target: MimeType, options: ConvertOptions): boolean {
  if (!track.codec) return false;
  const codec = audioTargetCodec(target, options);
  if (!codec) return false;
  const wantsRate = options.sampleRate !== undefined && options.sampleRate !== track.sampleRate;
  const wantsChannels = options.channels !== undefined && options.channels !== track.channels;
  const wantsBitrate =
    LOSSY_AUDIO.has(codec) && (options.bitrateKbps !== undefined || options.quality !== undefined);
  if (wantsRate || wantsChannels || wantsBitrate) return false;
  if (!holds(AUDIO_HOLDS, target, track.codec)) return false;
  const sourcePcm = track.codec.startsWith('pcm');
  const keepPcm =
    codec.startsWith('pcm') &&
    sourcePcm &&
    options.pcmFormat === undefined &&
    !(target === 'audio/aiff' && track.codec.startsWith('pcm-f'));
  return track.codec === codec || keepPcm;
}

/** The picture as the viewer sees it, then fitted by the resize options. */
function outputFrame(
  video: NonNullable<MediaFacts['video']>,
  options: ConvertOptions
): { width: number; height: number } {
  const swap = video.rotation === 90 || video.rotation === 270;
  const shown = swap
    ? { width: video.height, height: video.width }
    : { width: video.width, height: video.height };
  return fitDimensions(shown.width, shown.height, options.resize);
}

/** Whether the video track can be copied into a video target (mirrors the video plan). */
export function videoCopies(
  video: NonNullable<MediaFacts['video']>,
  target: MimeType,
  options: ConvertOptions
): boolean {
  if (!video.codec) return false;
  const shown = outputFrame(video, {});
  const fitted = outputFrame(video, options);
  const wantsChange =
    options.quality !== undefined ||
    options.videoBitrateKbps !== undefined ||
    options.frameRate !== undefined ||
    fitted.width !== shown.width ||
    fitted.height !== shown.height ||
    (options.videoCodec !== undefined && options.videoCodec !== video.codec);
  const bake = video.rotation !== 0 && !ROTATION_FLAG.has(target);
  return !wantsChange && !bake && holds(VIDEO_HOLDS, target, video.codec);
}

const category = (mime: MimeType) => formatForMime(mime)?.category;

function megapixels(width: number, height: number): string {
  const mp = (width * height) / 1e6;
  return `${mp >= 10 ? mp.toFixed(0) : mp.toFixed(1)} megapixels`;
}

/** The first engine that can run: `native` needs the browser to decode the source. */
function pickEngine(
  strategies: readonly HandlerStrategy[],
  decodable: boolean
): HandlerStrategy | null {
  return strategies.find((s) => s !== 'native' || decodable) ?? strategies[0] ?? null;
}

interface Resolved {
  engine: HandlerStrategy | null;
  mode: PlanMode;
  /** Video copied while the audio is re-encoded (a partial copy). */
  partialCopy: boolean;
  /** The source needs a decoder this browser lacks, and the chosen engine cannot make up for it. */
  undecodable: string | null;
}

function resolve(input: PreflightInput): Resolved {
  const { mime, target, options, facts, strategies } = input;
  const first = strategies[0];
  if (!first) return { engine: null, mode: 'reencode', partialCopy: false, undecodable: null };
  const from = category(mime);
  const to = category(target);
  const media = facts?.kind === 'media' ? facts : null;
  const draw =
    (from === 'image' && to !== 'image') ||
    (from === 'audio' && to !== 'audio') ||
    (from === 'video' && to === 'image');

  // Which track has to be decoded, and whether this browser can.
  const track = to === 'audio' || from === 'audio' ? media?.audio[0] : media?.video;
  const decodable = track ? track.canDecode !== false : true;
  const codec = track?.codec ?? null;

  if (first !== 'remux' || !media) {
    const engine = pickEngine(strategies, decodable);
    return {
      engine,
      mode: draw ? 'draw' : first === 'remux' ? 'copy' : 'reencode',
      partialCopy: false,
      undecodable: engine === 'native' && !decodable ? codecLabel(codec) : null,
    };
  }

  // A stream copy, if the container can take the streams as they are.
  const videoCopy = media.video ? videoCopies(media.video, target, options) : true;
  const audioCopy =
    to === 'audio'
      ? media.audio.length > 0 && audioCopies(media.audio[0]!, target, options)
      : media.audio.every((t) => !t.codec || holds(AUDIO_HOLDS, target, t.codec));
  if (videoCopy && audioCopy) {
    return { engine: 'remux', mode: 'copy', partialCopy: false, undecodable: null };
  }
  const rest = strategies.filter((s) => s !== 'remux');
  const engine = pickEngine(rest, decodable);
  return {
    engine,
    mode: 'reencode',
    partialCopy: to === 'video' && videoCopy && media.video !== null,
    undecodable: engine === 'native' && !decodable ? codecLabel(codec) : null,
  };
}

const BY: Record<Exclude<HandlerStrategy, 'remux'>, string> = {
  native: 'your browser’s own codecs',
  wasm: 'a codec built into this page',
  ffmpeg: 'the ffmpeg fallback',
};

function summarize(input: PreflightInput, plan: Resolved): string {
  const { mime, target, options } = input;
  const label = labelForMime(target);
  const from = category(mime);
  const to = category(target);
  if (plan.mode === 'copy') {
    return from === 'video' && to === 'audio'
      ? `The audio is copied out into ${label} untouched.`
      : `Streams copied into ${label} as they are: no re-encoding, no quality loss.`;
  }
  const by = plan.engine && plan.engine !== 'remux' ? BY[plan.engine] : BY.native;
  if (plan.mode === 'draw') {
    if (input.parts !== undefined && input.parts > 1)
      return `The images are laid out in order and encoded by ${by}.`;
    if (from === 'video' && target === 'image/gif')
      return 'Frames are decoded and redrawn as a GIF.';
    if (from === 'video')
      return options.frameMode === 'sheet'
        ? 'Frames are decoded and tiled into a contact sheet.'
        : `One frame is decoded and saved as ${label}.`;
    if (from === 'audio' && to === 'video')
      return `A still picture over the audio, encoded by ${by}.`;
    if (from === 'audio') return 'The sound is decoded and drawn as a picture.';
    if (from === 'image' && to === 'video') return `The frames are encoded as video by ${by}.`;
  }
  if (plan.partialCopy) return `Video copied as it is; the audio is re-encoded to fit ${label}.`;
  return `Decoded and re-encoded by ${by}.`;
}

function imageItems(
  facts: ImageFacts | null,
  input: PreflightInput,
  plan: Resolved,
  items: PreflightItem[]
): number | null {
  const { target, options, device, measured } = input;
  const dims = facts?.dimensions;
  if (!dims) return null;
  const pixels = dims.width * dims.height;
  const to = category(target);
  if (pixels > LIMITS.maxImageMegapixels * 1e6) {
    items.push({
      id: 'too-large-image',
      level: 'block',
      pill: 'Too large',
      text: `${dims.width}×${dims.height} (${megapixels(dims.width, dims.height)}) is more than a browser can decode reliably; the limit is ${LIMITS.maxImageMegapixels} megapixels.`,
    });
    return null;
  }
  // Decoded pixels, a resized copy and the encoder's working set: roughly three RGBA buffers.
  const needed = pixels * 4 * 3;
  if (device.memoryGb !== null && needed > device.memoryGb * 1024 ** 3 * 0.3) {
    items.push({
      id: 'image-memory',
      level: 'warn',
      text: `Decoding needs about ${formatBytes(needed)} of memory; this device has ${device.memoryGb} GB.`,
    });
  }
  if (to !== 'image' || plan.mode === 'draw') return null;
  const fitted = fitDimensions(dims.width, dims.height, options.resize);
  const outMp = (fitted.width * fitted.height) / 1e6;
  const estimate = imageSeconds(outMp, target, measured);
  const slowTarget = target === 'image/avif' || options.effort === 'slow';
  if (outMp > LIMITS.slowImageMegapixels && slowTarget && estimate === null) {
    items.push({
      id: 'slow-image',
      level: 'note',
      text: `${megapixels(fitted.width, fitted.height)}: ${target === 'image/avif' ? 'AVIF' : 'thorough'} encoding takes a while.`,
    });
  }
  return estimate;
}

function mediaItems(
  facts: MediaFacts,
  input: PreflightInput,
  plan: Resolved,
  items: PreflightItem[]
): number | null {
  const { mime, target, options, device, measured } = input;
  const from = category(mime);
  const to = category(target);
  const label = labelForMime(target);
  const start = Math.max(0, options.trim?.start ?? 0);
  const end = Math.min(options.trim?.end ?? facts.duration, facts.duration);
  const length = Math.max(0, end - start);

  if (to === 'audio' && facts.audio.length === 0) {
    items.push({
      id: 'no-audio',
      level: 'block',
      pill: 'No audio',
      text: `This file has no audio track, so there is nothing to make ${label} from.`,
    });
  }
  if (from === 'video' && to === 'image' && !facts.video) {
    items.push({
      id: 'no-video',
      level: 'block',
      pill: 'No video',
      text: 'This file has no video track, so no frame can be taken from it.',
    });
  }
  if (plan.undecodable) {
    items.push({
      id: 'cannot-decode',
      level: 'block',
      pill: 'No decoder',
      text: `This browser cannot decode ${plan.undecodable}, so it cannot re-encode this file.${
        to === 'video' ? ' MP4 or MKV can hold the stream as it is.' : ''
      }`,
    });
  } else if (plan.engine === 'ffmpeg' && plan.mode !== 'copy') {
    const track = to === 'audio' || from === 'audio' ? facts.audio[0] : facts.video;
    if (track && track.canDecode === false) {
      items.push({
        id: 'fallback-decoder',
        level: 'note',
        text: `This browser cannot decode ${codecLabel(track.codec)}, so the fallback converter does the whole job.`,
      });
    }
  }

  if (target === 'image/gif' && facts.video) {
    if (length > LIMITS.gifMaxSeconds) {
      items.push({
        id: 'gif-length',
        level: 'note',
        text: `GIFs are capped at ${LIMITS.gifMaxSeconds} s here; the clip will be cut at ${LIMITS.gifMaxSeconds} s. Trim to choose the range.`,
      });
    }
    const frame = outputFrame(facts.video, options);
    if (frame.width > LIMITS.gifMaxWidth) {
      items.push({
        id: 'gif-width',
        level: 'note',
        text: `Scaled down to ${LIMITS.gifMaxWidth} px wide; GIFs get very large above that.`,
      });
    }
  }

  if (plan.mode === 'reencode' && to === 'video' && facts.video && !plan.partialCopy) {
    const frame = outputFrame(facts.video, options);
    const engine = plan.engine === 'ffmpeg' ? 'ffmpeg' : 'native';
    const estimate = transcodeSeconds(
      engine,
      length,
      frame.width,
      frame.height,
      measured,
      device.isolated
    );
    if (estimate === null && length * frame.width * frame.height > 300 * 1920 * 1080) {
      items.push({
        id: 'long-reencode',
        level: 'note',
        text: 'A long re-encode. Measure speed in This device to get an estimate.',
      });
    }
    return estimate;
  }
  return null;
}

export function preflight(input: PreflightInput): Preflight {
  const { target, options, facts, bytes, parts, device } = input;
  const plan = resolve(input);
  const items: PreflightItem[] = [];
  let estimate: number | null = null;

  if (plan.engine === 'ffmpeg') {
    if (bytes > LIMITS.ffmpegRefuseBytes) {
      items.push({
        id: 'too-large-ffmpeg',
        level: 'block',
        pill: 'Too large',
        text: `${formatBytes(bytes)} is more than the fallback converter can take; it keeps the whole file in memory and stops at ${formatBytes(LIMITS.ffmpegRefuseBytes)}. Trim or split it first.`,
      });
    } else if (bytes > LIMITS.ffmpegWarnBytes) {
      items.push({
        id: 'large-ffmpeg',
        level: 'warn',
        text: `${formatBytes(bytes)} is large for the fallback converter: slow, and it holds the whole file in memory.`,
      });
    }
    if (!device.isolated) {
      items.push({
        id: 'ffmpeg-single-thread',
        level: 'note',
        text: 'Single-threaded here, so the fallback converter runs several times slower.',
      });
    }
  }

  if (parts !== undefined && parts > LIMITS.sequenceMaxImages) {
    items.push({
      id: 'sequence-count',
      level: 'block',
      pill: 'Too many',
      text: `${parts} images is more than one video can take here; the limit is ${LIMITS.sequenceMaxImages}.`,
    });
  }

  if (facts?.kind === 'image') {
    estimate = imageItems(facts, input, plan, items);
    if (category(target) === 'video' && facts.animated && facts.animationSeconds) {
      const plays = playCount(facts.animationSeconds, options);
      if (facts.animationSeconds * plays > LIMITS.animatedMaxSeconds) {
        const capped = Math.max(1, Math.floor(LIMITS.animatedMaxSeconds / facts.animationSeconds));
        items.push({
          id: 'animation-cap',
          level: 'note',
          text: `Capped at ${capped} ${capped === 1 ? 'play' : 'plays'}: converted animations are limited to ${LIMITS.animatedMaxSeconds / 60} minutes.`,
        });
      }
    }
  } else if (facts?.kind === 'media') {
    estimate = mediaItems(facts, input, plan, items);
  }

  if (device.mobile && bytes > LIMITS.mobileWarnBytes && plan.mode !== 'copy') {
    items.push({
      id: 'mobile-size',
      level: 'warn',
      text: `${formatBytes(bytes)} on a phone browser: little memory to spare, so this may fail. A laptop is the safer bet.`,
    });
  }

  items.sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]);
  return {
    engine: plan.engine,
    mode: plan.mode,
    summary: summarize(input, plan),
    estimate,
    items,
    blocked: items.some((item) => item.level === 'block'),
  };
}
