/**
 * A tiny TIFF/EXIF builder for tests and fixture generation. Independent of the code under
 * test so the parser and rewriter are checked against something they did not produce.
 */

export interface TiffEntrySpec {
  tag: number;
  type: number;
  count: number;
  data: number[];
}

export const TIFF_TAGS = {
  MAKE: 0x010f,
  MODEL: 0x0110,
  ORIENTATION: 0x0112,
  SOFTWARE: 0x0131,
  DATETIME: 0x0132,
  EXIF_IFD: 0x8769,
  GPS_IFD: 0x8825,
  EXPOSURE_TIME: 0x829a,
  DATETIME_ORIGINAL: 0x9003,
  GPS_VERSION: 0x0000,
  GPS_LATITUDE_REF: 0x0001,
  GPS_LATITUDE: 0x0002,
} as const;

export const ascii = (s: string): number[] => [...new TextEncoder().encode(s + '\0')];

export function short(le: boolean, tag: number, value: number): TiffEntrySpec {
  return {
    tag,
    type: 3,
    count: 1,
    data: le ? [value & 0xff, value >> 8] : [value >> 8, value & 0xff],
  };
}

export function text(tag: number, value: string): TiffEntrySpec {
  const data = ascii(value);
  return { tag, type: 2, count: data.length, data };
}

export function rational(le: boolean, tag: number, pairs: Array<[number, number]>): TiffEntrySpec {
  const u32 = (v: number) =>
    le
      ? [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff]
      : [(v >>> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
  return {
    tag,
    type: 5,
    count: pairs.length,
    data: pairs.flatMap(([n, d]) => [...u32(n), ...u32(d)]),
  };
}

export function bytesEntry(tag: number, values: number[]): TiffEntrySpec {
  return { tag, type: 1, count: values.length, data: values };
}

/**
 * Lays out IFD0 (+ optional Exif and GPS sub-IFDs, + optional thumbnail IFD1) and returns the
 * TIFF payload (no `Exif\0\0` prefix).
 */
export function buildTiff(
  le: boolean,
  ifd0: TiffEntrySpec[],
  exif: TiffEntrySpec[] | null,
  gps: TiffEntrySpec[] | null,
  withThumbnailIfd = false
): Uint8Array {
  const u16 = (v: number) => (le ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff]);
  const u32 = (v: number) =>
    le
      ? [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff]
      : [(v >>> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];

  const out: number[] = [le ? 0x49 : 0x4d, le ? 0x49 : 0x4d, ...u16(42), ...u32(8)];

  const layoutIfd = (specs: TiffEntrySpec[], nextIfd: number) => {
    const start = out.length;
    const tableLen = 2 + specs.length * 12 + 4;
    let valueCursor = start + tableLen;
    const table: number[] = [...u16(specs.length)];
    const values: number[] = [];
    for (const s of specs) {
      table.push(...u16(s.tag), ...u16(s.type), ...u32(s.count));
      if (s.data.length <= 4) {
        table.push(...s.data, ...new Array(4 - s.data.length).fill(0));
      } else {
        table.push(...u32(valueCursor));
        values.push(...s.data);
        if (s.data.length % 2) values.push(0);
        valueCursor += s.data.length + (s.data.length % 2);
      }
    }
    table.push(...u32(nextIfd));
    out.push(...table, ...values);
    return start;
  };

  const ifd0Specs = [...ifd0];
  const exifPointer: TiffEntrySpec | null = exif
    ? { tag: TIFF_TAGS.EXIF_IFD, type: 4, count: 1, data: u32(0) }
    : null;
  const gpsPointer: TiffEntrySpec | null = gps
    ? { tag: TIFF_TAGS.GPS_IFD, type: 4, count: 1, data: u32(0) }
    : null;
  if (exifPointer) ifd0Specs.push(exifPointer);
  if (gpsPointer) ifd0Specs.push(gpsPointer);

  const ifd0Start = layoutIfd(ifd0Specs, 0);
  const exifStart = exif ? layoutIfd(exif, 0) : 0;
  const gpsStart = gps ? layoutIfd(gps, 0) : 0;
  const ifd1Start = withThumbnailIfd
    ? layoutIfd([{ tag: 0x0201, type: 4, count: 1, data: u32(9999) }], 0)
    : 0;

  const patch = (tag: number, value: number) => {
    const idx = ifd0Specs.findIndex((s) => s.tag === tag);
    const at = ifd0Start + 2 + idx * 12 + 8;
    out.splice(at, 4, ...u32(value));
  };
  if (exifPointer) patch(TIFF_TAGS.EXIF_IFD, exifStart);
  if (gpsPointer) patch(TIFF_TAGS.GPS_IFD, gpsStart);
  if (withThumbnailIfd) {
    const nextAt = ifd0Start + 2 + ifd0Specs.length * 12;
    out.splice(nextAt, 4, ...u32(ifd1Start));
  }
  return Uint8Array.from(out);
}

/** A realistic little EXIF block: camera make/model, dates, exposure, orientation, and GPS. */
export function buildCameraExif(orientation: number, le = true): Uint8Array {
  return buildTiff(
    le,
    [
      text(TIFF_TAGS.MAKE, 'FixtureCam'),
      text(TIFF_TAGS.MODEL, 'FC-1'),
      short(le, TIFF_TAGS.ORIENTATION, orientation),
      text(TIFF_TAGS.SOFTWARE, 'make-fixtures'),
      text(TIFF_TAGS.DATETIME, '2026:09:02 12:00:00'),
    ],
    [
      rational(le, TIFF_TAGS.EXPOSURE_TIME, [[1, 60]]),
      text(TIFF_TAGS.DATETIME_ORIGINAL, '2026:09:02 11:59:59'),
    ],
    [
      bytesEntry(TIFF_TAGS.GPS_VERSION, [2, 3, 0, 0]),
      text(TIFF_TAGS.GPS_LATITUDE_REF, 'N'),
      rational(le, TIFF_TAGS.GPS_LATITUDE, [
        [35, 1],
        [12, 1],
        [3456, 100],
      ]),
    ],
    true
  );
}
