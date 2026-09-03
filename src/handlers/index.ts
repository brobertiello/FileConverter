import type { HandlerManifest } from '../core/types';
import { audioRemuxManifest, audioTranscodeManifest } from './audio/mediabunny/manifest';
import { canvasImageManifest } from './image/canvas/manifest';
import { imageCodecsManifest } from './image/codecs/manifest';
import { videoGifManifest } from './video/gif/manifest';
import { videoRemuxManifest, videoTranscodeManifest } from './video/mediabunny/manifest';

/**
 * Handlers that run inside the conversion workers. Adding a converter means adding its manifest
 * here (or in `./main.ts` for the rare main-thread handler) and nowhere else; the planner sorts,
 * so order is irrelevant, but ids must be unique.
 *
 * Keep this file light: manifests may import probes and metadata, never codec code. Codec
 * modules are reached only through `manifest.load()` inside a worker.
 */
export const HANDLER_MANIFESTS: readonly HandlerManifest[] = [
  imageCodecsManifest,
  canvasImageManifest,
  videoRemuxManifest,
  videoTranscodeManifest,
  videoGifManifest,
  audioRemuxManifest,
  audioTranscodeManifest,
];
