import { LIMITS } from '../../../config/limits';
import { ConversionError } from '../../../core/errors';
import { labelForMime } from '../../../core/formats';
import type { MimeType } from '../../../core/types';
import { installPakoGlobal } from './pako-shim';
import { fromImageData } from './pixels';
import type { DecodeMode, DecodedImage, ImageMetadata } from './types';

/**
 * Turns container bytes into RGBA pixels.
 *
 * Two roads: `managed` lets the browser decode (`createImageBitmap`), which applies the EXIF
 * orientation and converts colours to sRGB; `raw` uses a codec directly, which keeps the pixel
 * values exactly as stored so the source ICC profile can travel with them. HEIC and TIFF have no
 * browser decoder to speak of, so they always go through their own libraries.
 */

export interface DecodeRequest {
  bytes: Uint8Array;
  blob: Blob;
  mime: MimeType;
  metadata: ImageMetadata;
  mode: DecodeMode;
}

const RAW_DECODABLE: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
]);

export function canDecodeRaw(mime: MimeType): boolean {
  return RAW_DECODABLE.has(mime);
}

function tooLarge(width: number, height: number): ConversionError {
  const megapixels = ((width * height) / 1e6).toFixed(0);
  return new ConversionError(
    'too-large',
    `This image is ${width}×${height} (${megapixels} megapixels), more than a browser can decode reliably. Resize it below ${LIMITS.maxImageMegapixels} megapixels first.`
  );
}

function assertSize(width: number, height: number): void {
  if (width * height > LIMITS.maxImageMegapixels * 1e6) throw tooLarge(width, height);
}

function decodeFailure(mime: MimeType, error: unknown): ConversionError {
  return new ConversionError(
    'decode-failed',
    `Could not decode this ${labelForMime(mime)} file. It may be corrupt, or use a feature this browser cannot read.`,
    error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  );
}

async function decodeManaged(blob: Blob, mime: MimeType): Promise<DecodedImage> {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
    throw new ConversionError('unsupported-here', 'This browser cannot decode images in a worker.');
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, {
      imageOrientation: 'from-image',
      colorSpaceConversion: 'default',
      premultiplyAlpha: 'none',
    });
  } catch (error) {
    throw decodeFailure(mime, error);
  }
  try {
    assertSize(bitmap.width, bitmap.height);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new ConversionError('decode-failed', 'Could not create a drawing context.');
    ctx.drawImage(bitmap, 0, 0);
    const image = fromImageData(ctx.getImageData(0, 0, bitmap.width, bitmap.height));
    return { ...image, colorSpace: 'srgb', oriented: true, warnings: [] };
  } finally {
    bitmap.close();
  }
}

async function decodeRaw(bytes: Uint8Array, mime: MimeType): Promise<DecodedImage> {
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
  let image: ImageData | null;
  try {
    switch (mime) {
      case 'image/jpeg': {
        const { decode } = await import('@jsquash/jpeg');
        image = await decode(buffer, { preserveOrientation: false });
        break;
      }
      case 'image/png': {
        const { decode } = await import('@jsquash/png');
        image = await decode(buffer);
        break;
      }
      case 'image/webp': {
        const { decode } = await import('@jsquash/webp');
        image = await decode(buffer);
        break;
      }
      case 'image/avif': {
        const { decode } = await import('@jsquash/avif');
        image = await decode(buffer);
        break;
      }
      default:
        throw new ConversionError('decode-failed', `No raw decoder for ${labelForMime(mime)}.`);
    }
  } catch (error) {
    if (error instanceof ConversionError) throw error;
    throw decodeFailure(mime, error);
  }
  if (!image) throw decodeFailure(mime, 'decoder returned nothing');
  assertSize(image.width, image.height);
  return { ...fromImageData(image), colorSpace: 'source', oriented: false, warnings: [] };
}

async function decodeHeif(bytes: Uint8Array, mime: MimeType): Promise<DecodedImage> {
  const { default: createLibheif } = await import('libheif-js/libheif-wasm/libheif-bundle.mjs');
  const libheif = createLibheif();
  let images;
  try {
    images = new libheif.HeifDecoder().decode(bytes);
  } catch (error) {
    throw decodeFailure(mime, error);
  }
  if (!images || images.length === 0) throw decodeFailure(mime, 'no images in container');
  // libheif-js lists the primary image first; `is_primary()` itself references a helper that is
  // not always defined in the bundled build, so treat it as a hint rather than a requirement.
  const primary =
    images.find((img) => {
      try {
        return img.is_primary();
      } catch {
        return false;
      }
    }) ?? images[0]!;
  try {
    const width = primary.get_width();
    const height = primary.get_height();
    assertSize(width, height);
    const target = { data: new Uint8ClampedArray(width * height * 4), width, height };
    const result = await new Promise<{
      data: Uint8ClampedArray;
      width: number;
      height: number;
    } | null>((resolve) => primary.display(target, resolve));
    if (!result) throw decodeFailure(mime, 'libheif could not render the image');
    const warnings: string[] = [];
    if (images.length > 1)
      warnings.push(`This file holds ${images.length} images; only the primary one was converted.`);
    return { ...fromImageData(result), colorSpace: 'source', oriented: true, warnings };
  } finally {
    for (const img of images) img.free();
  }
}

async function decodeTiff(bytes: Uint8Array, mime: MimeType): Promise<DecodedImage> {
  installPakoGlobal();
  const UTIF = await import('utif');
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
  let ifds;
  try {
    ifds = UTIF.decode(buffer);
  } catch (error) {
    throw decodeFailure(mime, error);
  }
  const first = ifds[0];
  if (!first) throw decodeFailure(mime, 'no image directory');
  try {
    UTIF.decodeImage(buffer, first);
  } catch (error) {
    throw decodeFailure(mime, error);
  }
  const { width, height } = first;
  if (!width || !height) throw decodeFailure(mime, 'missing dimensions');
  assertSize(width, height);
  const rgba = UTIF.toRGBA8(first);
  const data = new Uint8ClampedArray(
    rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + rgba.byteLength) as ArrayBuffer
  );
  const warnings: string[] = [];
  if (ifds.length > 1)
    warnings.push(`This TIFF has ${ifds.length} pages; only the first was converted.`);
  return { data, width, height, colorSpace: 'source', oriented: false, warnings };
}

export async function decodeImage(request: DecodeRequest): Promise<DecodedImage> {
  const { bytes, blob, mime, mode } = request;
  switch (mime) {
    case 'image/heic':
    case 'image/heif': {
      // Safari can decode HEIC natively; use it when colour management is fine (managed mode).
      if (mode === 'managed') {
        try {
          return await decodeManaged(blob, mime);
        } catch {
          // fall through to libheif
        }
      }
      return decodeHeif(bytes, mime);
    }
    case 'image/tiff':
      return decodeTiff(bytes, mime);
    default: {
      // Without OffscreenCanvas in the worker (some WebKit builds) the codecs are the only road.
      const managedAvailable =
        typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined';
      if ((mode === 'raw' || !managedAvailable) && canDecodeRaw(mime)) {
        try {
          return await decodeRaw(bytes, mime);
        } catch (error) {
          if (error instanceof ConversionError && error.code === 'too-large') throw error;
          if (!managedAvailable) throw error;
          // Codec failed; the browser may still manage (loses the ICC, which the pipeline reports).
        }
      }
      return decodeManaged(blob, mime);
    }
  }
}
