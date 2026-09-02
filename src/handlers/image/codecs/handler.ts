import type { FormatHandler } from '../../../core/types';
import { convertImage } from '../shared/pipeline';
import { imageCodecsMeta } from './manifest';

export const imageCodecsHandler: FormatHandler = {
  ...imageCodecsMeta,
  isSupported: async () => typeof WebAssembly !== 'undefined',
  convert: convertImage,
};
