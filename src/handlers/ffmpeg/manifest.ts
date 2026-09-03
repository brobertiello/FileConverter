import type { HandlerManifest, HandlerMeta, MimeType } from '../../core/types';

/** Containers nothing lighter reads, plus everything mediabunny reads as a codec fallback. */
export const FFMPEG_INPUTS: readonly MimeType[] = [
  'video/x-msvideo',
  'video/x-ms-asf',
  'video/x-flv',
  'video/mpeg',
  'video/3gpp',
  'video/ogg',
  'audio/x-ms-wma',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-matroska',
  'audio/mpeg',
  'audio/wav',
  'audio/flac',
  'audio/mp4',
  'audio/aac',
  'audio/ogg',
  'audio/opus',
  'audio/aiff',
];

export const FFMPEG_OUTPUTS: readonly MimeType[] = [
  'video/mp4',
  'video/webm',
  'video/x-matroska',
  'video/quicktime',
  'video/x-msvideo',
  'image/gif',
  'audio/mpeg',
  'audio/wav',
  'audio/flac',
  'audio/mp4',
  'audio/aac',
  'audio/opus',
  'audio/ogg',
  'audio/aiff',
];

/**
 * The big hammer (handoff §4): a ~32 MB ffmpeg build that loads only when the planner finds no
 * lighter route. It orchestrates from the main thread because @ffmpeg/ffmpeg spawns its own
 * worker for the actual work, and one instance per page keeps memory in check.
 */
export const ffmpegMeta: HandlerMeta = {
  id: 'ffmpeg-wasm',
  label: 'ffmpeg.wasm (fallback)',
  category: 'video',
  inputs: FFMPEG_INPUTS,
  outputs: FFMPEG_OUTPUTS,
  strategy: 'ffmpeg',
  cost: 'heavy',
  license: 'GPL-2.0',
  runsOn: 'main',
};

export const ffmpegManifest: HandlerManifest = {
  ...ffmpegMeta,
  probe: async () => typeof WebAssembly !== 'undefined' && typeof Worker !== 'undefined',
  load: () => import('./handler').then((m) => m.ffmpegHandler),
};
