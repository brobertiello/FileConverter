import type { FormatHandler } from '../../../core/types';
import { convertAudio } from '../shared/convert';
import { audioRemuxMeta, audioTranscodeMeta } from './manifest';

export const audioRemuxHandler: FormatHandler = {
  ...audioRemuxMeta,
  isSupported: async () => true,
  convert: (input, output, options, onProgress) =>
    convertAudio(input, output, options, onProgress, 'remux'),
};

export const audioTranscodeHandler: FormatHandler = {
  ...audioTranscodeMeta,
  isSupported: async () => true,
  convert: (input, output, options, onProgress) =>
    convertAudio(input, output, options, onProgress, 'any'),
};
