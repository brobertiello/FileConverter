/**
 * Minimal EXIF (TIFF structure) reader and rewriter.
 *
 * Why hand-rolled: the metadata policy (handoff §6) needs three things no small maintained
 * library gives together in a worker: read the orientation, drop the GPS IFD *and its bytes*
 * (not just the pointer, which would leave the coordinates orphaned in the file), and drop the
 * embedded thumbnail (which is often the un-rotated, un-cropped original). Entries are copied
 * byte-for-byte in the source byte order, so only offsets are ever rewritten.
 */

export interface ExifEntry {
  tag: number;
  type: number;
  count: number;
  /** The value bytes (`typeSize * count` long), wherever they lived in the source. */
  data: Uint8Array;
}

export interface ParsedExif {
  littleEndian: boolean;
  ifd0: ExifEntry[];
  exif: ExifEntry[] | null;
  gps: ExifEntry[] | null;
  interop: ExifEntry[] | null;
  /** Orientation from IFD0, 1 when absent. */
  orientation: number;
}

export const TAG = {
  ORIENTATION: 0x0112,
  EXIF_IFD: 0x8769,
  GPS_IFD: 0x8825,
  INTEROP_IFD: 0xa005,
  ICC_PROFILE: 0x8773,
} as const;

/** Byte size of each TIFF data type, indexed by type id (0 is unused). */
const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];
const TYPE_SHORT = 3;
const TYPE_LONG = 4;

/**
 * Tags that describe pixel storage inside a TIFF file. They must never travel into the EXIF of
 * a JPEG/PNG/WebP (the EXIF spec forbids them and readers choke), and we carry ICC separately.
 */
const IMAGE_STRUCTURE_TAGS = new Set([
  0x00fe, 0x00ff, 0x0100, 0x0101, 0x0102, 0x0103, 0x0106, 0x0107, 0x0111, 0x0115, 0x0116, 0x0117,
  0x0118, 0x0119, 0x011c, 0x013d, 0x0140, 0x0142, 0x0143, 0x0144, 0x0145, 0x014a, 0x0152, 0x0153,
  0x0201, 0x0202, 0x8773,
]);

const MAX_ENTRIES = 1024;

function readU16(bytes: Uint8Array, offset: number, le: boolean): number {
  return le
    ? bytes[offset]! | (bytes[offset + 1]! << 8)
    : (bytes[offset]! << 8) | bytes[offset + 1]!;
}

function readU32(bytes: Uint8Array, offset: number, le: boolean): number {
  return le
    ? (bytes[offset]! |
        (bytes[offset + 1]! << 8) |
        (bytes[offset + 2]! << 16) |
        (bytes[offset + 3]! << 24)) >>>
        0
    : ((bytes[offset]! << 24) |
        (bytes[offset + 1]! << 16) |
        (bytes[offset + 2]! << 8) |
        bytes[offset + 3]!) >>>
        0;
}

function writeU16(bytes: Uint8Array, offset: number, value: number, le: boolean): void {
  if (le) {
    bytes[offset] = value & 0xff;
    bytes[offset + 1] = (value >>> 8) & 0xff;
  } else {
    bytes[offset] = (value >>> 8) & 0xff;
    bytes[offset + 1] = value & 0xff;
  }
}

function writeU32(bytes: Uint8Array, offset: number, value: number, le: boolean): void {
  if (le) {
    bytes[offset] = value & 0xff;
    bytes[offset + 1] = (value >>> 8) & 0xff;
    bytes[offset + 2] = (value >>> 16) & 0xff;
    bytes[offset + 3] = (value >>> 24) & 0xff;
  } else {
    bytes[offset] = (value >>> 24) & 0xff;
    bytes[offset + 1] = (value >>> 16) & 0xff;
    bytes[offset + 2] = (value >>> 8) & 0xff;
    bytes[offset + 3] = value & 0xff;
  }
}

function readIfd(bytes: Uint8Array, offset: number, le: boolean): ExifEntry[] | null {
  if (offset + 2 > bytes.length) return null;
  const count = readU16(bytes, offset, le);
  if (count > MAX_ENTRIES || offset + 2 + count * 12 > bytes.length) return null;
  const entries: ExifEntry[] = [];
  for (let i = 0; i < count; i++) {
    const at = offset + 2 + i * 12;
    const tag = readU16(bytes, at, le);
    const type = readU16(bytes, at + 2, le);
    const n = readU32(bytes, at + 4, le);
    const size = TYPE_SIZE[type];
    if (!size) continue; // unknown type: cannot size it, so drop it
    const byteLength = size * n;
    if (byteLength > 64 * 1024 * 1024) continue;
    let data: Uint8Array;
    if (byteLength <= 4) {
      data = bytes.slice(at + 8, at + 8 + byteLength);
    } else {
      const valueOffset = readU32(bytes, at + 8, le);
      if (valueOffset + byteLength > bytes.length) continue;
      data = bytes.slice(valueOffset, valueOffset + byteLength);
    }
    entries.push({ tag, type, count: n, data });
  }
  return entries;
}

function pointerOf(entries: ExifEntry[], tag: number, le: boolean): number | null {
  const entry = entries.find((e) => e.tag === tag);
  if (!entry || entry.data.length < 4) return null;
  return readU32(entry.data, 0, le);
}

/** Parses a TIFF-structured EXIF payload. Returns null when the header is not TIFF. */
export function parseExif(tiff: Uint8Array): ParsedExif | null {
  if (tiff.length < 8) return null;
  const b0 = tiff[0];
  const b1 = tiff[1];
  const le = b0 === 0x49 && b1 === 0x49;
  const be = b0 === 0x4d && b1 === 0x4d;
  if (!le && !be) return null;
  if (readU16(tiff, 2, le) !== 42) return null;
  const ifd0Offset = readU32(tiff, 4, le);
  const ifd0 = readIfd(tiff, ifd0Offset, le);
  if (!ifd0) return null;

  const subIfd = (entries: ExifEntry[], tag: number) => {
    const offset = pointerOf(entries, tag, le);
    return offset === null || offset === 0 || offset === ifd0Offset
      ? null
      : readIfd(tiff, offset, le);
  };

  const exif = subIfd(ifd0, TAG.EXIF_IFD);
  const gps = subIfd(ifd0, TAG.GPS_IFD);
  const interop = exif ? subIfd(exif, TAG.INTEROP_IFD) : null;

  const orientationEntry = ifd0.find((e) => e.tag === TAG.ORIENTATION && e.type === TYPE_SHORT);
  const orientation = orientationEntry ? readU16(orientationEntry.data, 0, le) : 1;

  return {
    littleEndian: le,
    ifd0,
    exif,
    gps,
    interop,
    orientation: orientation >= 1 && orientation <= 8 ? orientation : 1,
  };
}

export function readOrientation(tiff: Uint8Array): number {
  return parseExif(tiff)?.orientation ?? 1;
}

export function exifHasGps(parsed: ParsedExif): boolean {
  return parsed.gps !== null && parsed.gps.length > 0;
}

export interface RewriteOptions {
  /** Keep the GPS IFD. Default false: location is stripped. */
  keepGps?: boolean;
  /** Orientation to write when the source had one. Default 1 (pixels are already upright). */
  orientation?: number;
}

interface IfdBlock {
  entries: ExifEntry[];
  /** Absolute offset of the IFD table. */
  offset: number;
  /** Absolute offset where this IFD's out-of-line values start. */
  valuesOffset: number;
  valuesLength: number;
}

const even = (n: number) => n + (n & 1);

function planBlock(entries: ExifEntry[], offset: number): IfdBlock {
  const tableLength = 2 + entries.length * 12 + 4;
  let valuesLength = 0;
  for (const e of entries) if (e.data.length > 4) valuesLength += even(e.data.length);
  return { entries, offset, valuesOffset: offset + tableLength, valuesLength };
}

function endOf(block: IfdBlock): number {
  return block.valuesOffset + block.valuesLength;
}

function pointerEntry(tag: number, offset: number, le: boolean): ExifEntry {
  const data = new Uint8Array(4);
  writeU32(data, 0, offset, le);
  return { tag, type: TYPE_LONG, count: 1, data };
}

function writeBlock(out: Uint8Array, block: IfdBlock, le: boolean): void {
  const entries = [...block.entries].sort((a, b) => a.tag - b.tag);
  writeU16(out, block.offset, entries.length, le);
  let valueCursor = block.valuesOffset;
  entries.forEach((e, i) => {
    const at = block.offset + 2 + i * 12;
    writeU16(out, at, e.tag, le);
    writeU16(out, at + 2, e.type, le);
    writeU32(out, at + 4, e.count, le);
    if (e.data.length <= 4) {
      out.set(e.data, at + 8); // left-aligned in the 4-byte field, as the spec requires
    } else {
      writeU32(out, at + 8, valueCursor, le);
      out.set(e.data, valueCursor);
      valueCursor += even(e.data.length);
    }
  });
  writeU32(out, block.offset + 2 + entries.length * 12, 0, le); // no IFD1: thumbnail dropped
}

/**
 * Serialises a parsed EXIF back to a TIFF payload in the original byte order, without the GPS
 * IFD (unless `keepGps`), without the thumbnail IFD, with pixel-storage tags removed and the
 * orientation tag rewritten.
 */
export function rewriteExif(parsed: ParsedExif, options: RewriteOptions = {}): Uint8Array {
  const le = parsed.littleEndian;
  const keepGps = options.keepGps === true && parsed.gps !== null && parsed.gps.length > 0;
  const orientation = options.orientation ?? 1;

  const ifd0Entries = parsed.ifd0
    .filter(
      (e) => e.tag !== TAG.EXIF_IFD && e.tag !== TAG.GPS_IFD && !IMAGE_STRUCTURE_TAGS.has(e.tag)
    )
    .map((e) => {
      if (e.tag !== TAG.ORIENTATION || e.type !== TYPE_SHORT) return e;
      const data = new Uint8Array(2);
      writeU16(data, 0, orientation, le);
      return { ...e, count: 1, data };
    });
  const exifEntries = parsed.exif ? parsed.exif.filter((e) => e.tag !== TAG.INTEROP_IFD) : null;
  const interopEntries = parsed.interop;
  const gpsEntries = keepGps ? parsed.gps : null;

  // Lay out: header, IFD0, Exif IFD, Interop IFD, GPS IFD, each followed by its values.
  const ifd0Pointers = (exifEntries ? 1 : 0) + (gpsEntries ? 1 : 0);
  const exifPointers = interopEntries && exifEntries ? 1 : 0;
  let cursor = 8;
  const ifd0Block = planBlock(
    [...ifd0Entries, ...new Array<ExifEntry>(ifd0Pointers).fill(pointerEntry(0, 0, le))],
    cursor
  );
  cursor = endOf(ifd0Block);
  const exifBlock = exifEntries
    ? planBlock(
        [...exifEntries, ...new Array<ExifEntry>(exifPointers).fill(pointerEntry(0, 0, le))],
        cursor
      )
    : null;
  if (exifBlock) cursor = endOf(exifBlock);
  const interopBlock = interopEntries && exifBlock ? planBlock(interopEntries, cursor) : null;
  if (interopBlock) cursor = endOf(interopBlock);
  const gpsBlock = gpsEntries ? planBlock(gpsEntries, cursor) : null;
  if (gpsBlock) cursor = endOf(gpsBlock);

  // Now that offsets are known, replace the placeholder pointers with real ones.
  const ifd0Final = [...ifd0Entries];
  if (exifBlock) ifd0Final.push(pointerEntry(TAG.EXIF_IFD, exifBlock.offset, le));
  if (gpsBlock) ifd0Final.push(pointerEntry(TAG.GPS_IFD, gpsBlock.offset, le));
  ifd0Block.entries = ifd0Final;
  if (exifBlock && exifEntries) {
    const exifFinal = [...exifEntries];
    if (interopBlock) exifFinal.push(pointerEntry(TAG.INTEROP_IFD, interopBlock.offset, le));
    exifBlock.entries = exifFinal;
  }

  const out = new Uint8Array(cursor);
  out[0] = le ? 0x49 : 0x4d;
  out[1] = le ? 0x49 : 0x4d;
  writeU16(out, 2, 42, le);
  writeU32(out, 4, 8, le);
  writeBlock(out, ifd0Block, le);
  if (exifBlock) writeBlock(out, exifBlock, le);
  if (interopBlock) writeBlock(out, interopBlock, le);
  if (gpsBlock) writeBlock(out, gpsBlock, le);
  return out;
}

/** Reads an entry's value as an unsigned integer (SHORT/LONG), for callers that need one. */
export function entryAsNumber(entry: ExifEntry, le: boolean): number | null {
  if (entry.type === TYPE_SHORT && entry.data.length >= 2) return readU16(entry.data, 0, le);
  if ((entry.type === TYPE_LONG || entry.type === 13) && entry.data.length >= 4) {
    return readU32(entry.data, 0, le);
  }
  return null;
}
