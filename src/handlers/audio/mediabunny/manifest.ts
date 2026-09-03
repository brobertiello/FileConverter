import type { HandlerManifest, HandlerMeta, MimeType } from '../../../core/types';
import { VIDEO_CONTAINERS } from '../../video/mediabunny/manifest';
import { AUDIO_TARGETS } from '../shared/plan';

export const AUDIO_INPUTS: readonly MimeType[] = [
  'audio/mpeg',
  'audio/wav',
  'audio/flac',
  'audio/mp4',
  'audio/aac',
  'audio/ogg',
  'audio/opus',
  'audio/aiff',
  ...VIDEO_CONTAINERS,
];

/** Copies the audio packets into a new container: MP4 → M4A, WebM (Opus) → .opus, and so on. */
export const audioRemuxMeta: HandlerMeta = {
  id: 'mediabunny-audio-remux',
  label: 'Audio stream copy',
  category: 'audio',
  inputs: AUDIO_INPUTS,
  outputs: AUDIO_TARGETS,
  strategy: 'remux',
  cost: 'light',
  license: 'MPL-2.0',
};

/**
 * Decode → encode: WebCodecs for AAC and Opus, LAME (WASM) for MP3, the built-in TypeScript
 * encoder for FLAC, plain PCM for WAV and AIFF.
 */
export const audioTranscodeMeta: HandlerMeta = {
  id: 'mediabunny-audio',
  label: 'Audio encode',
  category: 'audio',
  inputs: AUDIO_INPUTS,
  outputs: AUDIO_TARGETS,
  strategy: 'native',
  cost: 'light',
  license: 'MPL-2.0',
};

export const audioRemuxManifest: HandlerManifest = {
  ...audioRemuxMeta,
  load: () => import('./handler').then((m) => m.audioRemuxHandler),
};

export const audioTranscodeManifest: HandlerManifest = {
  ...audioTranscodeMeta,
  load: () => import('./handler').then((m) => m.audioTranscodeHandler),
};
