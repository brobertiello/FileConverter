import type { FormatHandler } from '../../../core/types';
import { audioToImage } from '../shared/picture';
import { audioImageMeta } from './manifest';

export const audioImageHandler: FormatHandler = {
  ...audioImageMeta,
  isSupported: async () => true,
  convert: (input, output, options, onProgress) => audioToImage(input, output, options, onProgress),
};
