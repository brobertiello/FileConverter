import { probeCanvasEncode } from '../../../core/capabilities';
import type { HandlerManifest, HandlerMeta } from '../../../core/types';

/**
 * SVG → raster through the browser's own SVG engine (`<img>` + canvas). Runs on the main thread:
 * the documented exception to "everything in a worker", because no worker API can rasterise SVG
 * with the browser's fonts and fidelity, and the work itself is a single draw call.
 */
export const svgRasterMeta: HandlerMeta = {
  id: 'svg-raster',
  label: 'Browser SVG renderer',
  category: 'image',
  inputs: ['image/svg+xml'],
  outputs: ['image/png', 'image/jpeg', 'image/webp'],
  strategy: 'native',
  cost: 'trivial',
  license: 'native',
  runsOn: 'main',
};

export const svgRasterManifest: HandlerManifest = {
  ...svgRasterMeta,
  probe: ({ output }) => probeCanvasEncode(output),
  load: () => import('./handler').then((m) => m.svgRasterHandler),
};
