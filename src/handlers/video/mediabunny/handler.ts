import type { FormatHandler } from '../../../core/types';
import { convertVideo } from '../shared/convert';
import { videoRemuxMeta, videoTranscodeMeta } from './manifest';

export const videoRemuxHandler: FormatHandler = {
  ...videoRemuxMeta,
  isSupported: async () => true,
  convert: (input, output, options, onProgress) =>
    convertVideo(input, output, options, onProgress, 'remux'),
};

export const videoTranscodeHandler: FormatHandler = {
  ...videoTranscodeMeta,
  isSupported: async () =>
    typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined',
  convert: (input, output, options, onProgress) =>
    convertVideo(input, output, options, onProgress, 'any'),
};
