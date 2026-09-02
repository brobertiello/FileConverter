import { ascii, concat, readU16BE, startsWith, u16BE } from './bytes';

/**
 * JPEG APPn segment reading and writing. Enough to lift EXIF (APP1) and ICC (APP2, possibly
 * split across chunks) out of a file and put them into an encoder's fresh output.
 */

const SOI = 0xd8;
const SOS = 0xda;
const EOI = 0xd9;
const APP0 = 0xe0;
const APP1 = 0xe1;
const APP2 = 0xe2;

const EXIF_HEADER = ascii('Exif\0\0');
const ICC_HEADER = ascii('ICC_PROFILE\0');
/** Max payload per segment: 65535 minus the two length bytes. */
const MAX_SEGMENT_PAYLOAD = 65533;
const MAX_ICC_CHUNK = MAX_SEGMENT_PAYLOAD - ICC_HEADER.length - 2;

export interface JpegSegment {
  marker: number;
  /** Offset of the 0xFF that starts the segment. */
  start: number;
  /** Offset just past the segment. */
  end: number;
  payload: Uint8Array;
}

export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0xff && bytes[1] === SOI;
}

/** Segments from SOI up to (not including) SOS; the scan data follows `scanStart`. */
export function readJpegSegments(bytes: Uint8Array): {
  segments: JpegSegment[];
  scanStart: number;
} {
  const segments: JpegSegment[] = [];
  if (!isJpeg(bytes)) return { segments, scanStart: bytes.length };
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) break;
    let marker = bytes[i + 1]!;
    let start = i;
    while (marker === 0xff && i + 2 < bytes.length) {
      i += 1;
      marker = bytes[i + 1]!;
      start = i;
    }
    if (marker === SOS) return { segments, scanStart: start };
    if (marker === EOI) return { segments, scanStart: start };
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i = start + 2; // standalone marker, no length
      continue;
    }
    const length = readU16BE(bytes, start + 2);
    if (length < 2 || start + 2 + length > bytes.length) break;
    segments.push({
      marker,
      start,
      end: start + 2 + length,
      payload: bytes.slice(start + 4, start + 2 + length),
    });
    i = start + 2 + length;
  }
  return { segments, scanStart: bytes.length };
}

function isExifSegment(s: JpegSegment): boolean {
  return s.marker === APP1 && startsWith(s.payload, EXIF_HEADER);
}

function isIccSegment(s: JpegSegment): boolean {
  return s.marker === APP2 && startsWith(s.payload, ICC_HEADER);
}

export function extractJpegMetadata(bytes: Uint8Array): {
  exif: Uint8Array | null;
  icc: Uint8Array | null;
} {
  const { segments } = readJpegSegments(bytes);
  const exifSegment = segments.find(isExifSegment);
  const exif = exifSegment ? exifSegment.payload.slice(EXIF_HEADER.length) : null;

  const chunks = segments
    .filter(isIccSegment)
    .map((s) => ({
      seq: s.payload[ICC_HEADER.length]!,
      data: s.payload.slice(ICC_HEADER.length + 2),
    }))
    .sort((a, b) => a.seq - b.seq);
  const icc = chunks.length > 0 ? concat(chunks.map((c) => c.data)) : null;
  return { exif: exif && exif.length > 8 ? exif : null, icc: icc && icc.length > 128 ? icc : null };
}

function segment(marker: number, payload: Uint8Array | number[]): Uint8Array {
  return concat([[0xff, marker], u16BE(payload.length + 2), payload]);
}

export interface JpegInjectResult {
  bytes: Uint8Array;
  exifWritten: boolean;
  iccWritten: boolean;
}

/**
 * Rewrites `bytes` with the given EXIF (TIFF payload) and ICC profile, replacing any existing
 * ones. APP1/APP2 go right after a leading JFIF APP0 when present, otherwise right after SOI.
 * EXIF larger than one segment allows is skipped (reported through `exifWritten`).
 */
export function injectJpegMetadata(
  bytes: Uint8Array,
  meta: { exif?: Uint8Array | null; icc?: Uint8Array | null }
): JpegInjectResult {
  if (!isJpeg(bytes)) return { bytes, exifWritten: false, iccWritten: false };
  const { segments, scanStart } = readJpegSegments(bytes);

  const inserted: Uint8Array[] = [];
  let exifWritten = false;
  let iccWritten = false;
  if (meta.exif && meta.exif.length + EXIF_HEADER.length <= MAX_SEGMENT_PAYLOAD) {
    inserted.push(segment(APP1, concat([EXIF_HEADER, meta.exif])));
    exifWritten = true;
  }
  if (meta.icc && meta.icc.length > 0) {
    const total = Math.ceil(meta.icc.length / MAX_ICC_CHUNK);
    if (total <= 255) {
      for (let n = 0; n < total; n++) {
        const data = meta.icc.subarray(n * MAX_ICC_CHUNK, (n + 1) * MAX_ICC_CHUNK);
        inserted.push(segment(APP2, concat([ICC_HEADER, [n + 1, total], data])));
      }
      iccWritten = true;
    }
  }

  const kept = segments.filter(
    (s) =>
      !(isExifSegment(s) && meta.exif !== undefined) && !(isIccSegment(s) && meta.icc !== undefined)
  );
  const leadingApp0 = kept[0]?.marker === APP0 ? kept[0] : null;
  const rest = leadingApp0 ? kept.slice(1) : kept;

  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  if (leadingApp0) parts.push(bytes.subarray(leadingApp0.start, leadingApp0.end));
  parts.push(...inserted);
  for (const s of rest) parts.push(bytes.subarray(s.start, s.end));
  parts.push(bytes.subarray(scanStart));
  return { bytes: concat(parts), exifWritten, iccWritten };
}
