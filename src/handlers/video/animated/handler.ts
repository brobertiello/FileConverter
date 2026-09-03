import type { FormatHandler } from '../../../core/types';
import { animatedImageToVideo } from '../shared/animated';
import { animatedVideoMeta } from './manifest';

export const animatedVideoHandler: FormatHandler = {
  ...animatedVideoMeta,
  isSupported: async () =>
    typeof VideoEncoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined',
  convert: (input, output, options, onProgress) =>
    animatedImageToVideo(input, output, options, onProgress),
};
