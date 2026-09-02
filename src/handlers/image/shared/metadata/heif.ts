import { concat, fourcc, readU16BE, readU32BE } from './bytes';

/**
 * Just enough ISO-BMFF (HEIF/HEIC/AVIF) parsing to find the primary item's ICC profile (`colr`)
 * and the EXIF item. Pixel decoding is libheif's job; this only lifts metadata out so it can be
 * carried into the output. Orientation is deliberately not reported: libheif and browsers apply
 * the `irot`/`imir` transforms while decoding, so the EXIF orientation tag must be ignored.
 */

interface Box {
  type: string;
  start: number;
  /** Offset of the box payload (after size/type and any largesize). */
  payload: number;
  end: number;
}

function* boxes(bytes: Uint8Array, start: number, end: number): Generator<Box> {
  let i = start;
  while (i + 8 <= end) {
    let size = readU32BE(bytes, i);
    const type = fourcc(bytes, i + 4);
    let payload = i + 8;
    if (size === 1) {
      if (i + 16 > end) return;
      const hi = readU32BE(bytes, i + 8);
      const lo = readU32BE(bytes, i + 12);
      if (hi !== 0) return; // > 4 GB: not something we handle
      size = lo;
      payload = i + 16;
    } else if (size === 0) {
      size = end - i;
    }
    if (size < payload - i || i + size > end) return;
    yield { type, start: i, payload, end: i + size };
    i += size;
  }
}

function child(bytes: Uint8Array, parent: Box, type: string, payloadOffset = 0): Box | null {
  for (const b of boxes(bytes, parent.payload + payloadOffset, parent.end))
    if (b.type === type) return b;
  return null;
}

function readSized(bytes: Uint8Array, offset: number, size: number): number {
  if (size === 4) return readU32BE(bytes, offset);
  if (size === 8) return readU32BE(bytes, offset) === 0 ? readU32BE(bytes, offset + 4) : Number.NaN;
  return 0;
}

interface Extent {
  offset: number;
  length: number;
}

interface ItemLocation {
  constructionMethod: number;
  baseOffset: number;
  extents: Extent[];
}

function parseIloc(bytes: Uint8Array, iloc: Box): Map<number, ItemLocation> {
  const out = new Map<number, ItemLocation>();
  const version = bytes[iloc.payload]!;
  let p = iloc.payload + 4;
  const offsetSize = bytes[p]! >> 4;
  const lengthSize = bytes[p]! & 0xf;
  const baseOffsetSize = bytes[p + 1]! >> 4;
  const indexSize = version >= 1 ? bytes[p + 1]! & 0xf : 0;
  p += 2;
  const itemCount = version < 2 ? readU16BE(bytes, p) : readU32BE(bytes, p);
  p += version < 2 ? 2 : 4;
  for (let i = 0; i < itemCount && p < iloc.end; i++) {
    const itemId = version < 2 ? readU16BE(bytes, p) : readU32BE(bytes, p);
    p += version < 2 ? 2 : 4;
    let constructionMethod = 0;
    if (version >= 1) {
      constructionMethod = readU16BE(bytes, p) & 0xf;
      p += 2;
    }
    p += 2; // data_reference_index
    const baseOffset = readSized(bytes, p, baseOffsetSize);
    p += baseOffsetSize;
    const extentCount = readU16BE(bytes, p);
    p += 2;
    const extents: Extent[] = [];
    for (let e = 0; e < extentCount; e++) {
      p += indexSize;
      const offset = readSized(bytes, p, offsetSize);
      p += offsetSize;
      const length = readSized(bytes, p, lengthSize);
      p += lengthSize;
      extents.push({ offset, length });
    }
    out.set(itemId, { constructionMethod, baseOffset, extents });
  }
  return out;
}

function parseItemTypes(bytes: Uint8Array, iinf: Box): Map<number, string> {
  const types = new Map<number, string>();
  const version = bytes[iinf.payload]!;
  const listStart = iinf.payload + 4 + (version === 0 ? 2 : 4);
  for (const infe of boxes(bytes, listStart, iinf.end)) {
    if (infe.type !== 'infe') continue;
    const v = bytes[infe.payload]!;
    if (v < 2) continue;
    const idSize = v === 2 ? 2 : 4;
    const itemId =
      v === 2 ? readU16BE(bytes, infe.payload + 4) : readU32BE(bytes, infe.payload + 4);
    const itemType = fourcc(bytes, infe.payload + 4 + idSize + 2);
    types.set(itemId, itemType);
  }
  return types;
}

function itemData(bytes: Uint8Array, loc: ItemLocation, idat: Box | null): Uint8Array | null {
  const parts: Uint8Array[] = [];
  for (const ext of loc.extents) {
    let start: number;
    if (loc.constructionMethod === 0) start = loc.baseOffset + ext.offset;
    else if (loc.constructionMethod === 1 && idat)
      start = idat.payload + loc.baseOffset + ext.offset;
    else return null;
    if (!Number.isFinite(start) || start + ext.length > bytes.length) return null;
    parts.push(bytes.subarray(start, start + ext.length));
  }
  return parts.length ? concat(parts) : null;
}

/** Property indices (1-based into ipco) associated with an item, or null when unknown. */
function propertiesOf(bytes: Uint8Array, ipma: Box | null, itemId: number): number[] | null {
  if (!ipma) return null;
  const version = bytes[ipma.payload]!;
  const flags = readU32BE(bytes, ipma.payload) & 0xffffff;
  let p = ipma.payload + 4;
  const entryCount = readU32BE(bytes, p);
  p += 4;
  for (let i = 0; i < entryCount && p < ipma.end; i++) {
    const id = version < 1 ? readU16BE(bytes, p) : readU32BE(bytes, p);
    p += version < 1 ? 2 : 4;
    const count = bytes[p]!;
    p += 1;
    const indices: number[] = [];
    for (let a = 0; a < count; a++) {
      if (flags & 1) {
        indices.push(readU16BE(bytes, p) & 0x7fff);
        p += 2;
      } else {
        indices.push(bytes[p]! & 0x7f);
        p += 1;
      }
    }
    if (id === itemId) return indices;
  }
  return null;
}

function iccFromColr(bytes: Uint8Array, colr: Box): Uint8Array | null {
  const kind = fourcc(bytes, colr.payload);
  if (kind !== 'prof' && kind !== 'rICC') return null;
  const profile = bytes.subarray(colr.payload + 4, colr.end);
  return profile.length > 128 ? profile.slice() : null;
}

export interface HeifMetadata {
  exif: Uint8Array | null;
  icc: Uint8Array | null;
  animated: boolean;
}

export function extractHeifMetadata(bytes: Uint8Array): HeifMetadata {
  const result: HeifMetadata = { exif: null, icc: null, animated: false };
  let meta: Box | null = null;
  for (const b of boxes(bytes, 0, bytes.length)) {
    if (b.type === 'ftyp') {
      for (let o = b.payload; o + 4 <= b.end; o += 4) {
        const brand = fourcc(bytes, o);
        if (brand === 'avis' || brand === 'msf1' || brand === 'hevc') result.animated = true;
      }
    } else if (b.type === 'meta') {
      meta = b;
    }
  }
  if (!meta) return result;

  // meta is a FullBox: 4 bytes of version/flags before its children.
  const children = { ...meta, payload: meta.payload + 4 };
  const pitm = child(bytes, children, 'pitm');
  const iinf = child(bytes, children, 'iinf');
  const iloc = child(bytes, children, 'iloc');
  const iprp = child(bytes, children, 'iprp');
  const idat = child(bytes, children, 'idat');

  const primaryId = pitm
    ? bytes[pitm.payload] === 0
      ? readU16BE(bytes, pitm.payload + 4)
      : readU32BE(bytes, pitm.payload + 4)
    : null;

  // EXIF: the first item of type 'Exif'. Its payload starts with a 4-byte offset to the TIFF header.
  if (iinf && iloc) {
    const types = parseItemTypes(bytes, iinf);
    const locations = parseIloc(bytes, iloc);
    for (const [id, type] of types) {
      if (type !== 'Exif') continue;
      const loc = locations.get(id);
      const data = loc ? itemData(bytes, loc, idat) : null;
      if (!data || data.length < 12) continue;
      const tiffOffset = 4 + readU32BE(data, 0);
      if (tiffOffset < data.length) {
        result.exif = data.slice(tiffOffset);
        break;
      }
    }
  }

  // ICC: a colr property associated with the primary item, else the first usable colr.
  if (iprp) {
    const ipco = child(bytes, iprp, 'ipco');
    const ipma = child(bytes, iprp, 'ipma');
    if (ipco) {
      const properties = [...boxes(bytes, ipco.payload, ipco.end)];
      const indices = primaryId !== null ? propertiesOf(bytes, ipma, primaryId) : null;
      const candidates = indices
        ? indices.map((i) => properties[i - 1]).filter((p): p is Box => p !== undefined)
        : properties;
      for (const p of candidates) {
        if (p.type !== 'colr') continue;
        const icc = iccFromColr(bytes, p);
        if (icc) {
          result.icc = icc;
          break;
        }
      }
    }
  }
  return result;
}
