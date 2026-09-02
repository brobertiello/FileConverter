import type { HandlerManifest } from '../core/types';
import { svgRasterManifest } from './image/svg/manifest';
import { HANDLER_MANIFESTS } from './index';

/**
 * Handlers whose `convert` needs the DOM and therefore runs on the main thread. Their handler
 * modules must never be imported from worker code, which is why they live in a separate list
 * that only `core/run.ts` reads.
 */
export const MAIN_THREAD_MANIFESTS: readonly HandlerManifest[] = [svgRasterManifest];

/** Everything the planner can choose from on the main thread. */
export const ALL_MANIFESTS: readonly HandlerManifest[] = [
  ...HANDLER_MANIFESTS,
  ...MAIN_THREAD_MANIFESTS,
];
