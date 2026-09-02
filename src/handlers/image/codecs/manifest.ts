import type { HandlerManifest, HandlerMeta } from '../../../core/types';
import { IMAGE_OUTPUTS } from '../shared/encoders';

/**
 * The main image path: jSquash codecs (MozJPEG, libwebp, libavif, lodepng + oxipng), libheif
 * for HEIC, UTIF for TIFF, gifenc for GIF, plus hand-written BMP/ICO writers, all behind the
 * shared pipeline in `../shared/pipeline.ts`. Beats the browser canvas on output size, quality
 * control, and metadata handling; the canvas handler remains the fallback.
 */
export const imageCodecsMeta: HandlerMeta = {
  id: 'image-codecs',
  label: 'Image codecs',
  category: 'image',
  inputs: [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/avif',
    'image/gif',
    'image/bmp',
    'image/tiff',
    'image/heic',
    'image/heif',
    'image/x-icon',
  ],
  outputs: IMAGE_OUTPUTS,
  strategy: 'wasm',
  cost: 'light',
  license: 'MIT',
};

export const imageCodecsManifest: HandlerManifest = {
  ...imageCodecsMeta,
  probe: async () => typeof WebAssembly !== 'undefined',
  load: () => import('./handler').then((m) => m.imageCodecsHandler),
};
