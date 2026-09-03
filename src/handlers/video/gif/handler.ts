import type { FormatHandler } from '../../../core/types';
import { videoToGif } from '../shared/gif';
import { videoGifMeta } from './manifest';

export const videoGifHandler: FormatHandler = {
  ...videoGifMeta,
  isSupported: async () =>
    typeof VideoDecoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined',
  convert: (input, _output, options, onProgress) => videoToGif(input, options, onProgress),
};
