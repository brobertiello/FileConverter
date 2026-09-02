import { probeCanvasEncode } from '../../../core/capabilities';
import type { HandlerManifest, HandlerMeta } from '../../../core/types';

/**
 * Browser-native image path: decode with `createImageBitmap`, draw on an `OffscreenCanvas`,
 * encode with `convertToBlob`. Zero dependencies and hardware-accelerated; the fallback behind
 * the codec handler, which beats it on size, quality control, and metadata handling.
 */
export const canvasImageMeta: HandlerMeta = {
  id: 'canvas-image',
  label: 'Browser canvas',
  category: 'image',
  inputs: [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/bmp',
    'image/avif',
    'image/x-icon',
  ],
  outputs: ['image/png', 'image/jpeg', 'image/webp'],
  strategy: 'native',
  cost: 'trivial',
  license: 'native',
};

export const canvasImageManifest: HandlerManifest = {
  ...canvasImageMeta,
  probe: ({ output }) => probeCanvasEncode(output),
  load: () => import('./handler').then((m) => m.canvasImageHandler),
};
