import { ascii, concat, fourcc, readU24LE, readU32LE, startsWith, u24LE, u32LE } from './bytes';

/**
 * WebP RIFF chunk reading and writing for ICCP and EXIF chunks. Writing into a simple (VP8/VP8L
 * only) file requires promoting it to the extended layout with a VP8X header.
 */

const RIFF = ascii('RIFF');
const WEBP = ascii('WEBP');
const EXIF_PREFIX = ascii('Exif\0\0');

const FLAG_ANIMATION = 0x02;
const FLAG_XMP = 0x04;
const FLAG_EXIF = 0x08;
const FLAG_ALPHA = 0x10;
const FLAG_ICC = 0x20;

export interface WebpChunk {
  fourcc: string;
  data: Uint8Array;
  start: number;
  /** Offset past the chunk including its padding byte. */
  end: number;
}

export function isWebp(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && startsWith(bytes, RIFF) && startsWith(bytes, WEBP, 8);
}

export function readWebpChunks(bytes: Uint8Array): WebpChunk[] {
  const chunks: WebpChunk[] = [];
  if (!isWebp(bytes)) return chunks;
  let i = 12;
  while (i + 8 <= bytes.length) {
    const size = readU32LE(bytes, i + 4);
    const dataStart = i + 8;
    const dataEnd = dataStart + size;
    if (dataEnd > bytes.length) break;
    const end = dataEnd + (size & 1);
    chunks.push({
      fourcc: fourcc(bytes, i),
      data: bytes.subarray(dataStart, dataEnd),
      start: i,
      end,
    });
    i = end;
  }
  return chunks;
}

function chunk(id: string, data: Uint8Array | number[]): Uint8Array {
  return concat([ascii(id), u32LE(data.length), data, data.length & 1 ? [0] : []]);
}

/** Canvas size and alpha flag straight from a VP8 or VP8L bitstream header. */
export function readWebpBitstreamInfo(
  chunks: WebpChunk[]
): { width: number; height: number; alpha: boolean } | null {
  const vp8l = chunks.find((c) => c.fourcc === 'VP8L');
  if (vp8l && vp8l.data.length >= 5 && vp8l.data[0] === 0x2f) {
    const bits = readU32LE(vp8l.data, 1);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >>> 14) & 0x3fff) + 1,
      alpha: ((bits >>> 28) & 1) === 1,
    };
  }
  const vp8 = chunks.find((c) => c.fourcc === 'VP8 ');
  if (
    vp8 &&
    vp8.data.length >= 10 &&
    vp8.data[3] === 0x9d &&
    vp8.data[4] === 0x01 &&
    vp8.data[5] === 0x2a
  ) {
    return {
      width: (vp8.data[6]! | (vp8.data[7]! << 8)) & 0x3fff,
      height: (vp8.data[8]! | (vp8.data[9]! << 8)) & 0x3fff,
      alpha: chunks.some((c) => c.fourcc === 'ALPH'),
    };
  }
  return null;
}

export function extractWebpMetadata(bytes: Uint8Array): {
  exif: Uint8Array | null;
  icc: Uint8Array | null;
  animated: boolean;
} {
  const chunks = readWebpChunks(bytes);
  const vp8x = chunks.find((c) => c.fourcc === 'VP8X');
  const animated =
    vp8x !== undefined && vp8x.data.length >= 1 && (vp8x.data[0]! & FLAG_ANIMATION) !== 0;
  const exifChunk = chunks.find((c) => c.fourcc === 'EXIF');
  const iccChunk = chunks.find((c) => c.fourcc === 'ICCP');
  let exif: Uint8Array | null = null;
  if (exifChunk) {
    const data = startsWith(exifChunk.data, EXIF_PREFIX)
      ? exifChunk.data.subarray(EXIF_PREFIX.length)
      : exifChunk.data;
    if (data.length > 8) exif = data.slice();
  }
  const icc = iccChunk && iccChunk.data.length > 128 ? iccChunk.data.slice() : null;
  return { exif, icc, animated };
}

/**
 * Writes ICCP/EXIF chunks (replacing existing ones) and makes sure a VP8X header with the right
 * flags exists. `width`/`height`/`hasAlpha` are used only when a VP8X must be created and the
 * bitstream cannot be parsed.
 */
export function injectWebpMetadata(
  bytes: Uint8Array,
  meta: {
    exif?: Uint8Array | null;
    icc?: Uint8Array | null;
    width?: number;
    height?: number;
    hasAlpha?: boolean;
  }
): { bytes: Uint8Array; exifWritten: boolean; iccWritten: boolean } {
  const chunks = readWebpChunks(bytes);
  if (chunks.length === 0) return { bytes, exifWritten: false, iccWritten: false };

  const writeIcc = !!meta.icc && meta.icc.length > 0;
  const writeExif = !!meta.exif && meta.exif.length > 0;

  const existingVp8x = chunks.find((c) => c.fourcc === 'VP8X');
  const info = readWebpBitstreamInfo(chunks);
  const width = info?.width ?? meta.width ?? 0;
  const height = info?.height ?? meta.height ?? 0;
  if (!existingVp8x && (width === 0 || height === 0)) {
    return { bytes, exifWritten: false, iccWritten: false };
  }

  let flags = existingVp8x && existingVp8x.data.length >= 1 ? existingVp8x.data[0]! : 0;
  if (!existingVp8x && (info?.alpha || meta.hasAlpha)) flags |= FLAG_ALPHA;
  flags = writeIcc ? flags | FLAG_ICC : meta.icc === undefined ? flags : flags & ~FLAG_ICC;
  flags = writeExif ? flags | FLAG_EXIF : meta.exif === undefined ? flags : flags & ~FLAG_EXIF;
  flags &= FLAG_ANIMATION | FLAG_XMP | FLAG_EXIF | FLAG_ALPHA | FLAG_ICC;

  const vp8xData = existingVp8x
    ? concat([[flags], existingVp8x.data.subarray(1)])
    : concat([[flags, 0, 0, 0], u24LE(width - 1), u24LE(height - 1)]);
  if (existingVp8x && existingVp8x.data.length >= 10) {
    // keep the canvas size the file already declares
    const w = readU24LE(existingVp8x.data, 4) + 1;
    const h = readU24LE(existingVp8x.data, 7) + 1;
    if (w <= 0 || h <= 0) return { bytes, exifWritten: false, iccWritten: false };
  }

  const dropped = new Set<string>(['VP8X']);
  if (meta.icc !== undefined) dropped.add('ICCP');
  if (meta.exif !== undefined) dropped.add('EXIF');

  const body: Uint8Array[] = [chunk('VP8X', vp8xData)];
  if (writeIcc) body.push(chunk('ICCP', meta.icc!));
  // Everything else in original order: ANIM/ANMF/ALPH/VP8/VP8L/XMP...
  const remaining = chunks.filter((c) => !dropped.has(c.fourcc));
  const xmp = remaining.filter((c) => c.fourcc === 'XMP ');
  const images = remaining.filter((c) => c.fourcc !== 'XMP ' && c.fourcc !== 'ICCP');
  const keptIcc = remaining.filter((c) => c.fourcc === 'ICCP');
  for (const c of keptIcc) body.push(bytes.subarray(c.start, c.end));
  for (const c of images) body.push(bytes.subarray(c.start, c.end));
  if (writeExif) body.push(chunk('EXIF', meta.exif!));
  for (const c of xmp) body.push(bytes.subarray(c.start, c.end));

  const payload = concat([WEBP, ...body]);
  return {
    bytes: concat([RIFF, u32LE(payload.length), payload]),
    exifWritten: writeExif,
    iccWritten: writeIcc,
  };
}
