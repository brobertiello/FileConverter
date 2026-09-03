import type { FormatHandler } from '../../../core/types';
import { videoToImage } from '../shared/frames';
import { videoFramesMeta } from './manifest';

export const videoFramesHandler: FormatHandler = {
  ...videoFramesMeta,
  isSupported: async () =>
    typeof VideoDecoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined',
  convert: (input, output, options, onProgress) => videoToImage(input, output, options, onProgress),
};
