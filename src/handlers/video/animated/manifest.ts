import type { HandlerManifest, HandlerMeta } from '../../../core/types';
import { VIDEO_CONTAINERS } from '../mediabunny/manifest';

/**
 * Animated GIF → MP4, WebM, MKV or MOV: frames decoded by WebCodecs' ImageDecoder (or a pure
 * GIF decoder where the browser lacks it), painted onto a canvas and encoded through WebCodecs.
 */
export const animatedVideoMeta: HandlerMeta = {
  id: 'animated-video',
  label: 'GIF to video',
  category: 'video',
  inputs: ['image/gif'],
  outputs: VIDEO_CONTAINERS,
  strategy: 'native',
  cost: 'light',
  license: 'MIT',
};

export const animatedVideoManifest: HandlerManifest = {
  ...animatedVideoMeta,
  probe: async () => typeof VideoEncoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined',
  load: () => import('./handler').then((m) => m.animatedVideoHandler),
};
