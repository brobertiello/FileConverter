import type { FormatHandler } from '../../../core/types';
import { imagesToVideo } from '../shared/sequence';
import { imageSequenceMeta } from './manifest';

export const imageSequenceHandler: FormatHandler = {
  ...imageSequenceMeta,
  isSupported: async (pair) =>
    typeof OffscreenCanvas !== 'undefined' &&
    (pair.output === 'image/gif' || typeof VideoEncoder !== 'undefined'),
  convert: (input, output, options, onProgress) =>
    imagesToVideo(input, output, options, onProgress),
};
