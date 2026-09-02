import type { HandlerManifest } from '../core/types';
import { canvasImageManifest } from './image/canvas/manifest';

/**
 * The one list of handlers. Adding a converter means adding its manifest here and nowhere
 * else; the planner sorts, so order is irrelevant, but ids must be unique.
 *
 * Keep this file light: manifests may import probes and metadata, never codec code. Codec
 * modules are reached only through `manifest.load()` inside a worker.
 */
export const HANDLER_MANIFESTS: readonly HandlerManifest[] = [canvasImageManifest];
