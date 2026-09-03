import type { HandlerManifest, HandlerMeta, MimeType } from '../../../core/types';
import { VIDEO_CONTAINERS } from '../mediabunny/manifest';

/** Every still image format the image pipeline decodes. */
export const SEQUENCE_INPUTS: readonly MimeType[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/bmp',
  'image/tiff',
  'image/heic',
  'image/heif',
];

export const SEQUENCE_OUTPUTS: readonly MimeType[] = [...VIDEO_CONTAINERS, 'image/gif'];

/**
 * A set of images → timelapse or slideshow video, or an animated GIF. Only offered to sequence
 * jobs (several images folded into one), never to a single file.
 */
export const imageSequenceMeta: HandlerMeta = {
  id: 'image-sequence',
  label: 'Images to video',
  category: 'image',
  inputs: SEQUENCE_INPUTS,
  outputs: SEQUENCE_OUTPUTS,
  strategy: 'native',
  cost: 'light',
  license: 'MIT',
  experimental: true,
  accepts: 'sequence',
};

export const imageSequenceManifest: HandlerManifest = {
  ...imageSequenceMeta,
  probe: async (pair) =>
    typeof OffscreenCanvas !== 'undefined' &&
    (pair.output === 'image/gif' || typeof VideoEncoder !== 'undefined'),
  load: () => import('./handler').then((m) => m.imageSequenceHandler),
};
