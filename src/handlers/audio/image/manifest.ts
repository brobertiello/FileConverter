import type { HandlerManifest, HandlerMeta, MimeType } from '../../../core/types';
import { AUDIO_ONLY_INPUTS } from '../../video/still/manifest';

export const AUDIO_PICTURE_OUTPUTS: readonly MimeType[] = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
];

/**
 * Audio → waveform or spectrogram picture. Experimental: the drawing is deterministic and
 * tested, but what people want from it (axes, colours, sizes) is still being explored.
 */
export const audioImageMeta: HandlerMeta = {
  id: 'audio-image',
  label: 'Audio to picture',
  category: 'audio',
  inputs: AUDIO_ONLY_INPUTS,
  outputs: AUDIO_PICTURE_OUTPUTS,
  strategy: 'native',
  cost: 'light',
  license: 'MPL-2.0',
  experimental: true,
};

export const audioImageManifest: HandlerManifest = {
  ...audioImageMeta,
  load: () => import('./handler').then((m) => m.audioImageHandler),
};
