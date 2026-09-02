import type { ResizeOptions } from '../../../core/types';
import { ConversionError } from '../../../core/errors';
import { fromImageData, toImageData } from './pixels';
import type { RgbaImage } from './types';

/** Applies `scale`, then shrinks (never enlarges) to fit `maxWidth`/`maxHeight`. */
export function fitDimensions(
  width: number,
  height: number,
  resize: ResizeOptions | undefined
): { width: number; height: number } {
  let w = width;
  let h = height;
  if (resize?.scale !== undefined && resize.scale > 0 && resize.scale < 1) {
    w *= resize.scale;
    h *= resize.scale;
  }
  const byWidth = resize?.maxWidth !== undefined && w > resize.maxWidth ? resize.maxWidth / w : 1;
  const byHeight =
    resize?.maxHeight !== undefined && h > resize.maxHeight ? resize.maxHeight / h : 1;
  const ratio = Math.min(byWidth, byHeight);
  return { width: Math.max(1, Math.round(w * ratio)), height: Math.max(1, Math.round(h * ratio)) };
}

/** Largest size that fits inside `box`×`box` while keeping the aspect ratio (may enlarge). */
export function fitInSquare(
  width: number,
  height: number,
  box: number
): { width: number; height: number } {
  const ratio = box / Math.max(width, height);
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

async function resizeWithCanvas(
  image: RgbaImage,
  width: number,
  height: number
): Promise<RgbaImage> {
  if (typeof OffscreenCanvas === 'undefined') {
    throw new ConversionError('unsupported-here', 'Resizing is not available in this browser.');
  }
  const bitmap = await createImageBitmap(toImageData(image), { premultiplyAlpha: 'none' });
  try {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new ConversionError('encode-failed', 'Could not create a drawing context.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    return fromImageData(ctx.getImageData(0, 0, width, height));
  } finally {
    bitmap.close();
  }
}

/**
 * High-quality resample through @jsquash/resize (Lanczos3, premultiplied), with the canvas as a
 * fallback if the WASM cannot load. Returns the input untouched when the size already matches.
 */
export async function resizeImage(
  image: RgbaImage,
  width: number,
  height: number
): Promise<RgbaImage> {
  if (width === image.width && height === image.height) return image;
  try {
    const { default: resize } = await import('@jsquash/resize');
    const out = await resize(toImageData(image), {
      width,
      height,
      method: 'lanczos3',
      premultiply: true,
      linearRGB: false,
    });
    return fromImageData(out);
  } catch (error) {
    if (error instanceof ConversionError) throw error;
    return resizeWithCanvas(image, width, height);
  }
}
