import type { HandlerManifest, HandlerMeta, MimeType } from '../../../core/types';

export const VIDEO_CONTAINERS: readonly MimeType[] = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-matroska',
];

/**
 * Container change without re-encoding (handoff §5, the flagship MOV → MP4 path). Needs no
 * codecs at all: packets are copied, rotation and timing metadata preserved. The handler
 * declines (so the planner falls through) when the file would need re-encoding.
 */
export const videoRemuxMeta: HandlerMeta = {
  id: 'mediabunny-remux',
  label: 'Container remux',
  category: 'video',
  inputs: VIDEO_CONTAINERS,
  outputs: VIDEO_CONTAINERS,
  strategy: 'remux',
  cost: 'light',
  license: 'MPL-2.0',
};

/** Decode → encode through WebCodecs when the codec, size, quality, or rotation must change. */
export const videoTranscodeMeta: HandlerMeta = {
  id: 'mediabunny-transcode',
  label: 'WebCodecs transcode',
  category: 'video',
  inputs: VIDEO_CONTAINERS,
  outputs: VIDEO_CONTAINERS,
  strategy: 'native',
  cost: 'light',
  license: 'MPL-2.0',
};

export const videoRemuxManifest: HandlerManifest = {
  ...videoRemuxMeta,
  load: () => import('./handler').then((m) => m.videoRemuxHandler),
};

export const videoTranscodeManifest: HandlerManifest = {
  ...videoTranscodeMeta,
  probe: async () => typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined',
  load: () => import('./handler').then((m) => m.videoTranscodeHandler),
};
