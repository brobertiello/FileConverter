import type { FormatHandler } from '../../../core/types';
import { audioToVideo } from '../shared/still';
import { audioVideoMeta } from './manifest';

export const audioVideoHandler: FormatHandler = {
  ...audioVideoMeta,
  isSupported: async () =>
    typeof VideoEncoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined',
  convert: (input, output, options, onProgress) => audioToVideo(input, output, options, onProgress),
};
