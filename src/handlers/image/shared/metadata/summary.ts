import { readU32BE } from './bytes';
import type { ExifEntry, ParsedExif } from './exif';

/**
 * Human-readable views of metadata for the "eye" in the properties panel: a handful of EXIF
 * fields people actually recognise, the GPS position as decimal degrees, and the ICC profile's
 * name. Read-only and forgiving: anything malformed is simply left out.
 */

export interface SummaryItem {
  label: string;
  value: string;
}

const TYPE_ASCII = 2;
const TYPE_SHORT = 3;
const TYPE_LONG = 4;
const TYPE_RATIONAL = 5;
const TYPE_SRATIONAL = 10;

function u16(data: Uint8Array, offset: number, le: boolean): number {
  return le ? data[offset]! | (data[offset + 1]! << 8) : (data[offset]! << 8) | data[offset + 1]!;
}

function u32(data: Uint8Array, offset: number, le: boolean): number {
  return le
    ? (data[offset]! | (data[offset + 1]! << 8) | (data[offset + 2]! << 16)) +
        data[offset + 3]! * 0x1000000
    : (data[offset]! * 0x1000000 +
        ((data[offset + 1]! << 16) | (data[offset + 2]! << 8) | data[offset + 3]!)) >>>
        0;
}

function ascii(entry: ExifEntry): string | null {
  if (entry.type !== TYPE_ASCII) return null;
  const text = new TextDecoder('latin1').decode(entry.data).replace(/\0+$/, '').trim();
  return text.length ? text : null;
}

function integer(entry: ExifEntry, le: boolean): number | null {
  if (entry.type === TYPE_SHORT && entry.data.length >= 2) return u16(entry.data, 0, le);
  if (entry.type === TYPE_LONG && entry.data.length >= 4) return u32(entry.data, 0, le);
  return null;
}

function rational(entry: ExifEntry, le: boolean, index = 0): number | null {
  if (
    (entry.type !== TYPE_RATIONAL && entry.type !== TYPE_SRATIONAL) ||
    entry.data.length < 8 * (index + 1)
  ) {
    return null;
  }
  const at = index * 8;
  let numerator = u32(entry.data, at, le);
  let denominator = u32(entry.data, at + 4, le);
  if (entry.type === TYPE_SRATIONAL) {
    numerator = numerator | 0;
    denominator = denominator | 0;
  }
  if (denominator === 0) return null;
  return numerator / denominator;
}

const find = (entries: ExifEntry[] | null, tag: number): ExifEntry | undefined =>
  entries?.find((entry) => entry.tag === tag);

function formatExposure(seconds: number): string {
  if (seconds >= 1) return `${Number(seconds.toFixed(1))} s`;
  return `1/${Math.round(1 / seconds)} s`;
}

/** The EXIF fields worth showing, in a sensible order. Empty when none are present. */
export function summarizeExif(parsed: ParsedExif): SummaryItem[] {
  const le = parsed.littleEndian;
  const items: SummaryItem[] = [];
  const text = (entries: ExifEntry[] | null, tag: number, label: string) => {
    const entry = find(entries, tag);
    const value = entry ? ascii(entry) : null;
    if (value) items.push({ label, value });
  };

  const make = find(parsed.ifd0, 0x010f);
  const model = find(parsed.ifd0, 0x0110);
  const camera = [make && ascii(make), model && ascii(model)].filter(Boolean).join(' ');
  if (camera) items.push({ label: 'Camera', value: camera });
  text(parsed.exif, 0xa434, 'Lens');
  text(parsed.exif, 0x9003, 'Taken');
  text(parsed.ifd0, 0x0132, 'Modified');

  const exposure = find(parsed.exif, 0x829a);
  const fNumber = find(parsed.exif, 0x829d);
  const iso = find(parsed.exif, 0x8827);
  const focal = find(parsed.exif, 0x920a);
  const exposureValue = exposure ? rational(exposure, le) : null;
  const fValue = fNumber ? rational(fNumber, le) : null;
  const isoValue = iso ? integer(iso, le) : null;
  const focalValue = focal ? rational(focal, le) : null;
  const shot = [
    exposureValue !== null && exposureValue > 0 ? formatExposure(exposureValue) : null,
    fValue !== null && fValue > 0 ? `f/${Number(fValue.toFixed(1))}` : null,
    isoValue !== null ? `ISO ${isoValue}` : null,
    focalValue !== null && focalValue > 0 ? `${Number(focalValue.toFixed(1))} mm` : null,
  ].filter((part): part is string => part !== null);
  if (shot.length) items.push({ label: 'Exposure', value: shot.join(' · ') });

  const width = find(parsed.exif, 0xa002);
  const height = find(parsed.exif, 0xa003);
  const w = width ? integer(width, le) : null;
  const h = height ? integer(height, le) : null;
  if (w && h) items.push({ label: 'Recorded size', value: `${w}×${h}` });

  if (parsed.orientation > 1) {
    items.push({ label: 'Orientation tag', value: String(parsed.orientation) });
  }
  text(parsed.ifd0, 0x0131, 'Software');
  text(parsed.ifd0, 0x013b, 'Artist');
  text(parsed.ifd0, 0x8298, 'Copyright');
  text(parsed.ifd0, 0x010e, 'Description');
  return items;
}

export interface GpsPosition {
  /** Decimal degrees; either half can be missing in a damaged or partial block. */
  latitude?: number;
  longitude?: number;
  altitude?: number;
}

/** Decimal-degree position from the GPS IFD, or null when it holds no coordinate at all. */
export function exifGpsPosition(parsed: ParsedExif): GpsPosition | null {
  const gps = parsed.gps;
  if (!gps) return null;
  const le = parsed.littleEndian;
  const degrees = (tag: number): number | null => {
    const entry = find(gps, tag);
    if (!entry) return null;
    const d = rational(entry, le, 0);
    const m = rational(entry, le, 1);
    const s = rational(entry, le, 2);
    if (d === null) return null;
    return d + (m ?? 0) / 60 + (s ?? 0) / 3600;
  };
  const ref = (tag: number): string | null => {
    const entry = find(gps, tag);
    return entry ? ascii(entry) : null;
  };
  const lat = degrees(0x0002);
  const lon = degrees(0x0004);
  if (lat === null && lon === null) return null;
  const position: GpsPosition = {};
  if (lat !== null) position.latitude = ref(0x0001) === 'S' ? -lat : lat;
  if (lon !== null) position.longitude = ref(0x0003) === 'W' ? -lon : lon;
  const altitudeEntry = find(gps, 0x0006);
  const altitude = altitudeEntry ? rational(altitudeEntry, le) : null;
  if (altitude !== null) {
    const below = find(gps, 0x0005)?.data[0] === 1;
    position.altitude = below ? -altitude : altitude;
  }
  return position;
}

export function formatPosition(position: GpsPosition): string {
  const parts: string[] = [];
  if (position.latitude !== undefined) {
    parts.push(`${Math.abs(position.latitude).toFixed(5)}° ${position.latitude >= 0 ? 'N' : 'S'}`);
  }
  if (position.longitude !== undefined) {
    parts.push(
      `${Math.abs(position.longitude).toFixed(5)}° ${position.longitude >= 0 ? 'E' : 'W'}`
    );
  }
  if (position.latitude === undefined || position.longitude === undefined) {
    parts.push(position.latitude === undefined ? 'latitude missing' : 'longitude missing');
  }
  if (position.altitude !== undefined) parts.push(`${Math.round(position.altitude)} m`);
  return parts.join(', ');
}

export interface IccInfo {
  /** Profile description, when the 'desc' tag is readable. */
  description: string | null;
  /** Data colour space from the header, e.g. "RGB". */
  colorSpace: string;
  version: string;
  bytes: number;
}

const fourcc = (bytes: Uint8Array, at: number) =>
  String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);

/** Reads the profile description ('desc' tag, v2 text or v4 mluc) and the header basics. */
export function describeIcc(icc: Uint8Array): IccInfo {
  const info: IccInfo = {
    description: null,
    colorSpace: icc.length >= 20 ? fourcc(icc, 16).trim() : '',
    version: icc.length >= 12 ? `${icc[8]}.${icc[9]! >> 4}` : '',
    bytes: icc.length,
  };
  if (icc.length < 132) return info;
  try {
    const count = readU32BE(icc, 128);
    for (let i = 0; i < Math.min(count, 256); i++) {
      const at = 132 + i * 12;
      if (at + 12 > icc.length) break;
      if (fourcc(icc, at) !== 'desc') continue;
      const offset = readU32BE(icc, at + 4);
      const size = readU32BE(icc, at + 8);
      if (offset + size > icc.length || size < 12) break;
      const type = fourcc(icc, offset);
      if (type === 'desc') {
        const length = readU32BE(icc, offset + 8);
        const text = new TextDecoder('latin1')
          .decode(icc.subarray(offset + 12, offset + 12 + Math.min(length, size - 12)))
          .replace(/\0+$/, '');
        info.description = text || null;
      } else if (type === 'mluc') {
        const records = readU32BE(icc, offset + 8);
        if (records > 0) {
          const length = readU32BE(icc, offset + 20);
          const start = offset + readU32BE(icc, offset + 24);
          if (start + length <= icc.length) {
            info.description =
              new TextDecoder('utf-16be').decode(icc.subarray(start, start + length)).trim() ||
              null;
          }
        }
      }
      break;
    }
  } catch {
    // A malformed profile just has no name.
  }
  return info;
}
