import type { HandlerManifest, HandlerMeta, MimeType } from '../../../core/types';
import { VIDEO_CONTAINERS } from '../mediabunny/manifest';

export const FRAME_OUTPUTS: readonly MimeType[] = ['image/png', 'image/jpeg', 'image/webp'];

/**
 * Video → picture: one frame at a chosen time, or (experimental, chosen in the options) a
 * contact sheet of evenly spaced frames. Decoding through WebCodecs via mediabunny's CanvasSink,
 * encoding through the shared image encoders.
 */
export const videoFramesMeta: HandlerMeta = {
  id: 'video-frames',
  label: 'Video to image',
  category: 'video',
  inputs: VIDEO_CONTAINERS,
  outputs: FRAME_OUTPUTS,
  strategy: 'native',
  cost: 'light',
  license: 'MPL-2.0',
};

export const videoFramesManifest: HandlerManifest = {
  ...videoFramesMeta,
  probe: async () => typeof VideoDecoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined',
  load: () => import('./handler').then((m) => m.videoFramesHandler),
};
