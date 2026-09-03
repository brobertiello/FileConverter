import type { HandlerManifest } from '../core/types';
import { ffmpegAudioManifest, ffmpegManifest } from './ffmpeg/manifest';
import { svgRasterManifest } from './image/svg/manifest';
import { HANDLER_MANIFESTS } from './index';

/**
 * Handlers whose `convert` runs on the main thread. Their handler modules must never be imported
 * from worker code, which is why they live in a separate list that only `core/run.ts` reads.
 * SVG needs the DOM; ffmpeg.wasm brings its own worker and is kept to one instance per page.
 */
export const MAIN_THREAD_MANIFESTS: readonly HandlerManifest[] = [
  svgRasterManifest,
  ffmpegManifest,
  ffmpegAudioManifest,
];

/** Everything the planner can choose from on the main thread. */
export const ALL_MANIFESTS: readonly HandlerManifest[] = [
  ...HANDLER_MANIFESTS,
  ...MAIN_THREAD_MANIFESTS,
];
