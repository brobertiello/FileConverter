import type { HandlerManifest, HandlerMeta, MimeType } from '../../../core/types';
import { VIDEO_CONTAINERS } from '../mediabunny/manifest';

/** Pure audio formats: the video containers reach the audio handlers, not this one. */
export const AUDIO_ONLY_INPUTS: readonly MimeType[] = [
  'audio/mpeg',
  'audio/wav',
  'audio/flac',
  'audio/mp4',
  'audio/aac',
  'audio/ogg',
  'audio/opus',
  'audio/aiff',
];

/**
 * Audio → MP4, WebM, MKV or MOV with a still picture: the cover art by default, a colour or an
 * attached image otherwise. Audio is copied when the container can hold it and re-encoded
 * through WebCodecs when it cannot.
 */
export const audioVideoMeta: HandlerMeta = {
  id: 'audio-video',
  label: 'Audio to video',
  category: 'audio',
  inputs: AUDIO_ONLY_INPUTS,
  outputs: VIDEO_CONTAINERS,
  strategy: 'native',
  cost: 'light',
  license: 'MPL-2.0',
};

export const audioVideoManifest: HandlerManifest = {
  ...audioVideoMeta,
  probe: async () => typeof VideoEncoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined',
  load: () => import('./handler').then((m) => m.audioVideoHandler),
};
