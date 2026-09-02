import { unzlibSync, zlibSync } from 'fflate';
import { ascii, concat, crc32, readU32BE, startsWith, u32BE } from './bytes';

/** PNG chunk reading and writing for iCCP (ICC profile) and eXIf (EXIF) chunks. */

const SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const EXIF_PREFIX = ascii('Exif\0\0');

export interface PngChunk {
  type: string;
  data: Uint8Array;
  start: number;
  end: number;
}

export function isPng(bytes: Uint8Array): boolean {
  return startsWith(bytes, SIGNATURE);
}

export function readPngChunks(bytes: Uint8Array): PngChunk[] {
  const chunks: PngChunk[] = [];
  if (!isPng(bytes)) return chunks;
  let i = SIGNATURE.length;
  while (i + 12 <= bytes.length) {
    const length = readU32BE(bytes, i);
    const type = String.fromCharCode(bytes[i + 4]!, bytes[i + 5]!, bytes[i + 6]!, bytes[i + 7]!);
    const end = i + 12 + length;
    if (end > bytes.length) break;
    chunks.push({ type, data: bytes.subarray(i + 8, i + 8 + length), start: i, end });
    i = end;
    if (type === 'IEND') break;
  }
  return chunks;
}

function chunk(type: string, data: Uint8Array | number[]): Uint8Array {
  const body = concat([ascii(type), data]);
  return concat([u32BE(data.length), body, u32BE(crc32(body))]);
}

export function extractPngMetadata(bytes: Uint8Array): {
  exif: Uint8Array | null;
  icc: Uint8Array | null;
  animated: boolean;
} {
  const chunks = readPngChunks(bytes);
  let exif: Uint8Array | null = null;
  let icc: Uint8Array | null = null;
  let animated = false;
  for (const c of chunks) {
    if (c.type === 'eXIf' && !exif) {
      const data = startsWith(c.data, EXIF_PREFIX) ? c.data.subarray(EXIF_PREFIX.length) : c.data;
      if (data.length > 8) exif = data.slice();
    } else if (c.type === 'iCCP' && !icc) {
      const nameEnd = c.data.indexOf(0);
      if (nameEnd > 0 && nameEnd + 2 <= c.data.length && c.data[nameEnd + 1] === 0) {
        try {
          const profile = unzlibSync(c.data.subarray(nameEnd + 2));
          if (profile.length > 128) icc = profile;
        } catch {
          // corrupt profile: ignore
        }
      }
    } else if (c.type === 'acTL') {
      animated = true;
    }
  }
  return { exif, icc, animated };
}

/**
 * Inserts iCCP and/or eXIf right after IHDR, removing existing iCCP/eXIf chunks (and sRGB when a
 * profile is written, since the spec forbids both). Unknown input is returned unchanged.
 */
export function injectPngMetadata(
  bytes: Uint8Array,
  meta: { exif?: Uint8Array | null; icc?: Uint8Array | null }
): { bytes: Uint8Array; exifWritten: boolean; iccWritten: boolean } {
  const chunks = readPngChunks(bytes);
  if (chunks.length === 0 || chunks[0]?.type !== 'IHDR') {
    return { bytes, exifWritten: false, iccWritten: false };
  }
  const inserted: Uint8Array[] = [];
  let iccWritten = false;
  let exifWritten = false;
  if (meta.icc && meta.icc.length > 0) {
    inserted.push(
      chunk('iCCP', concat([ascii('ICC profile\0'), [0], zlibSync(meta.icc, { level: 9 })]))
    );
    iccWritten = true;
  }
  if (meta.exif && meta.exif.length > 0) {
    inserted.push(chunk('eXIf', meta.exif));
    exifWritten = true;
  }
  const dropTypes = new Set<string>();
  if (meta.icc !== undefined) dropTypes.add('iCCP');
  if (meta.exif !== undefined) dropTypes.add('eXIf');
  if (iccWritten) dropTypes.add('sRGB');

  const parts: Uint8Array[] = [
    SIGNATURE,
    bytes.subarray(chunks[0].start, chunks[0].end),
    ...inserted,
  ];
  for (const c of chunks.slice(1)) {
    if (!dropTypes.has(c.type)) parts.push(bytes.subarray(c.start, c.end));
  }
  return { bytes: concat(parts), exifWritten, iccWritten };
}
