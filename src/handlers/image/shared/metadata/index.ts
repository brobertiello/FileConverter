import type { MimeType } from '../../../../core/types';
import { EMPTY_METADATA, type ImageMetadata } from '../types';
import { ascii, startsWith } from './bytes';
import { exifHasGps, parseExif, rewriteExif, TAG } from './exif';
import { extractHeifMetadata } from './heif';
import { extractJpegMetadata, injectJpegMetadata } from './jpeg';
import { extractPngMetadata, injectPngMetadata } from './png';
import { extractWebpMetadata, injectWebpMetadata } from './webp';

/** Output formats into which EXIF and ICC can be written. */
export const METADATA_CAPABLE: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

function finish(exif: Uint8Array | null, icc: Uint8Array | null, animated: boolean): ImageMetadata {
  const parsed = exif ? parseExif(exif) : null;
  return {
    exif: parsed ? exif : null,
    icc,
    orientation: parsed?.orientation ?? 1,
    hasGps: parsed ? exifHasGps(parsed) : false,
    animated,
  };
}

const NETSCAPE = ascii('NETSCAPE2.0');

/** Heuristic: a looping extension or more than one graphic-control block means animation. */
function gifIsAnimated(bytes: Uint8Array): boolean {
  let controls = 0;
  for (let i = 0; i + 3 <= bytes.length; i++) {
    if (bytes[i] === 0x21) {
      if (bytes[i + 1] === 0xff && startsWith(bytes, NETSCAPE, i + 3)) return true;
      if (bytes[i + 1] === 0xf9 && bytes[i + 2] === 0x04 && ++controls > 1) return true;
    }
  }
  return false;
}

/** Reads EXIF, ICC, orientation, GPS presence, and animation from the container bytes. */
export function readImageMetadata(bytes: Uint8Array, mime: MimeType): ImageMetadata {
  try {
    switch (mime) {
      case 'image/jpeg': {
        const { exif, icc } = extractJpegMetadata(bytes);
        return finish(exif, icc, false);
      }
      case 'image/png': {
        const { exif, icc, animated } = extractPngMetadata(bytes);
        return finish(exif, icc, animated);
      }
      case 'image/webp': {
        const { exif, icc, animated } = extractWebpMetadata(bytes);
        return finish(exif, icc, animated);
      }
      case 'image/heic':
      case 'image/heif':
      case 'image/avif': {
        const { exif, icc, animated } = extractHeifMetadata(bytes);
        // Decoders apply irot/imir themselves; the EXIF tag must not be applied a second time.
        return { ...finish(exif, icc, animated), orientation: 1 };
      }
      case 'image/tiff': {
        const parsed = parseExif(bytes);
        if (!parsed) return EMPTY_METADATA;
        const iccEntry = parsed.ifd0.find((e) => e.tag === TAG.ICC_PROFILE);
        return {
          exif: bytes,
          icc: iccEntry && iccEntry.data.length > 128 ? iccEntry.data : null,
          orientation: parsed.orientation,
          hasGps: exifHasGps(parsed),
          animated: false,
        };
      }
      case 'image/gif':
        return { ...EMPTY_METADATA, animated: gifIsAnimated(bytes) };
      default:
        return EMPTY_METADATA;
    }
  } catch {
    return EMPTY_METADATA;
  }
}

/**
 * EXIF payload to write: GPS dropped unless asked for, thumbnail dropped, orientation reset
 * because the pixels have been made upright. Null when the source EXIF is unreadable.
 */
export function prepareExifForOutput(exif: Uint8Array, keepGps: boolean): Uint8Array | null {
  const parsed = parseExif(exif);
  if (!parsed) return null;
  try {
    return rewriteExif(parsed, { keepGps, orientation: 1 });
  } catch {
    return null;
  }
}

export interface OutputMetadata {
  /** `null` removes any existing EXIF; `undefined` leaves the encoder output as is. */
  exif?: Uint8Array | null;
  icc?: Uint8Array | null;
  width: number;
  height: number;
  hasAlpha: boolean;
}

export interface InjectResult {
  bytes: Uint8Array;
  exifWritten: boolean;
  iccWritten: boolean;
}

export function injectImageMetadata(
  bytes: Uint8Array,
  mime: MimeType,
  meta: OutputMetadata
): InjectResult {
  switch (mime) {
    case 'image/jpeg':
      return injectJpegMetadata(bytes, meta);
    case 'image/png':
      return injectPngMetadata(bytes, meta);
    case 'image/webp':
      return injectWebpMetadata(bytes, meta);
    default:
      return { bytes, exifWritten: false, iccWritten: false };
  }
}
