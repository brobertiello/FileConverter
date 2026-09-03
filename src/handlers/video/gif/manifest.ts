import type { HandlerManifest, HandlerMeta } from '../../../core/types';
import { VIDEO_CONTAINERS } from '../mediabunny/manifest';

/** Video → animated GIF: WebCodecs frame extraction (via mediabunny) plus gifenc. */
export const videoGifMeta: HandlerMeta = {
  id: 'video-gif',
  label: 'Video to GIF',
  category: 'video',
  inputs: VIDEO_CONTAINERS,
  outputs: ['image/gif'],
  strategy: 'native',
  cost: 'light',
  license: 'MIT',
};

export const videoGifManifest: HandlerManifest = {
  ...videoGifMeta,
  probe: async () => typeof VideoDecoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined',
  load: () => import('./handler').then((m) => m.videoGifHandler),
};
