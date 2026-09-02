import { probeCanvasEncode } from '../../../core/capabilities';
import { ConversionError } from '../../../core/errors';
import { labelForMime } from '../../../core/formats';
import type { FormatHandler } from '../../../core/types';
import { fitDimensions } from '../shared/resize';
import { canvasImageMeta } from './manifest';

const NO_ALPHA: ReadonlySet<string> = new Set(['image/jpeg', 'image/bmp']);

/**
 * Fallback image path with zero dependencies. The codec handler wins the planner for images;
 * this one runs when WASM cannot load or a codec rejects the file.
 */
export const canvasImageHandler: FormatHandler = {
  ...canvasImageMeta,

  isSupported: ({ output }) => probeCanvasEncode(output),

  async convert(input, output, options, onProgress) {
    onProgress({ phase: 'decoding', ratio: 0.1 });
    let bitmap: ImageBitmap;
    try {
      // `from-image` bakes EXIF orientation into the pixels, which is the metadata policy's
      // "apply, then strip" default (handoff §6) at no extra cost.
      bitmap = await createImageBitmap(input.blob, { imageOrientation: 'from-image' });
    } catch (error) {
      throw new ConversionError(
        'decode-failed',
        `Your browser could not decode this ${labelForMime(input.mime)} file.`,
        error instanceof Error ? error.message : String(error)
      );
    }

    const warnings: string[] = [];
    try {
      const { width, height } = fitDimensions(bitmap.width, bitmap.height, options.resize);
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new ConversionError('encode-failed', 'Could not create a drawing context.');

      if (NO_ALPHA.has(output) && !NO_ALPHA.has(input.mime)) {
        const background = options.background ?? '#ffffff';
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, width, height);
        warnings.push(
          `${labelForMime(output)} has no transparency; any transparent areas were filled with ${background}.`
        );
      }
      ctx.drawImage(bitmap, 0, 0, width, height);

      onProgress({ phase: 'encoding', ratio: 0.6 });
      const blob = await canvas.convertToBlob(
        options.quality !== undefined && output !== 'image/png'
          ? { type: output, quality: options.quality }
          : { type: output }
      );
      if (blob.type !== output) {
        throw new ConversionError(
          'unsupported-here',
          `Your browser cannot encode ${labelForMime(output)}.`,
          `convertToBlob returned ${blob.type || 'an untyped blob'}`
        );
      }

      if (input.mime === 'image/gif')
        warnings.push('Only the first frame of an animated GIF is kept.');
      if (options.metadata === 'keep') {
        warnings.push(
          'The browser canvas path cannot carry metadata; EXIF and ICC data were dropped.'
        );
      }
      onProgress({ phase: 'finalizing', ratio: 1 });
      return { blob, mime: output, warnings, dimensions: { width, height } };
    } finally {
      bitmap.close();
    }
  },
};
