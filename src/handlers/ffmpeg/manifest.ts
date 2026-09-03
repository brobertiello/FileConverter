import type { HandlerManifest, HandlerMeta, MimeType } from '../../core/types';

/** Containers nothing lighter reads, plus everything mediabunny reads as a codec fallback. */
export const FFMPEG_VIDEO_INPUTS: readonly MimeType[] = [
  'video/x-msvideo',
  'video/x-ms-asf',
  'video/x-flv',
  'video/mpeg',
  'video/3gpp',
  'video/ogg',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-matroska',
];

export const FFMPEG_AUDIO_INPUTS: readonly MimeType[] = [
  'audio/x-ms-wma',
  'audio/mpeg',
  'audio/wav',
  'audio/flac',
  'audio/mp4',
  'audio/aac',
  'audio/ogg',
  'audio/opus',
  'audio/aiff',
];

export const FFMPEG_VIDEO_OUTPUTS: readonly MimeType[] = [
  'video/mp4',
  'video/webm',
  'video/x-matroska',
  'video/quicktime',
  'video/x-msvideo',
  'image/gif',
];

export const FFMPEG_AUDIO_OUTPUTS: readonly MimeType[] = [
  'audio/mpeg',
  'audio/wav',
  'audio/flac',
  'audio/mp4',
  'audio/aac',
  'audio/opus',
  'audio/ogg',
  'audio/aiff',
];

/** Kept for the handler object and older imports; the planner sees the two manifests below. */
export const FFMPEG_INPUTS: readonly MimeType[] = [...FFMPEG_VIDEO_INPUTS, ...FFMPEG_AUDIO_INPUTS];
export const FFMPEG_OUTPUTS: readonly MimeType[] = [
  ...FFMPEG_VIDEO_OUTPUTS,
  ...FFMPEG_AUDIO_OUTPUTS,
];

const shared = {
  label: 'ffmpeg.wasm (fallback)',
  strategy: 'ffmpeg',
  cost: 'heavy',
  license: 'GPL-2.0',
  runsOn: 'main',
} as const satisfies Partial<HandlerMeta>;

/**
 * The big hammer (handoff §4): a ~32 MB ffmpeg build that loads only when the planner finds no
 * lighter route. It orchestrates from the main thread because @ffmpeg/ffmpeg spawns its own
 * worker for the actual work, and one instance per page keeps memory in check.
 *
 * Two manifests share one handler so the planner never pairs an audio input with a video target
 * (there is no picture to encode) while video inputs still reach every audio output.
 */
export const ffmpegMeta: HandlerMeta = {
  ...shared,
  id: 'ffmpeg-wasm',
  category: 'video',
  inputs: FFMPEG_VIDEO_INPUTS,
  outputs: FFMPEG_OUTPUTS,
};

export const ffmpegAudioMeta: HandlerMeta = {
  ...shared,
  id: 'ffmpeg-wasm-audio',
  category: 'audio',
  inputs: FFMPEG_AUDIO_INPUTS,
  outputs: FFMPEG_AUDIO_OUTPUTS,
};

const probe = async () => typeof WebAssembly !== 'undefined' && typeof Worker !== 'undefined';
const load = () => import('./handler').then((m) => m.ffmpegHandler);

export const ffmpegManifest: HandlerManifest = { ...ffmpegMeta, probe, load };
export const ffmpegAudioManifest: HandlerManifest = { ...ffmpegAudioMeta, probe, load };
