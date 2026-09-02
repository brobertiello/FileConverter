import { describe, expect, it } from 'vitest';
import {
  ascii,
  buildTiff,
  bytesEntry,
  rational,
  short,
  text,
  TIFF_TAGS,
} from '../../../../../tests/support/tiff-builder';
import { entryAsNumber, exifHasGps, parseExif, readOrientation, rewriteExif, TAG } from './exif';

const MAKE = text(TIFF_TAGS.MAKE, 'Test');
const STRIP_OFFSETS = { tag: 0x0111, type: 4, count: 1, data: [1, 2, 3, 4] };
const DATE = text(TIFF_TAGS.DATETIME_ORIGINAL, '2026:09:02 12:00:00');
const GPS_VERSION = bytesEntry(TIFF_TAGS.GPS_VERSION, [2, 3, 0, 0]);
const GPS_LAT = { tag: TIFF_TAGS.GPS_LATITUDE, type: 5, count: 3, data: new Array(24).fill(7) };

for (const le of [true, false]) {
  describe(`EXIF (${le ? 'little' : 'big'} endian)`, () => {
    const exposure = rational(le, TIFF_TAGS.EXPOSURE_TIME, [[1, 60]]);
    const tiff = buildTiff(
      le,
      [MAKE, short(le, TIFF_TAGS.ORIENTATION, 6), STRIP_OFFSETS],
      [exposure, DATE],
      [GPS_VERSION, GPS_LAT],
      true
    );

    it('parses IFD0, the Exif and GPS sub-IFDs, and the orientation', () => {
      const parsed = parseExif(tiff);
      expect(parsed).not.toBeNull();
      expect(parsed!.littleEndian).toBe(le);
      expect(parsed!.orientation).toBe(6);
      expect(readOrientation(tiff)).toBe(6);
      expect(exifHasGps(parsed!)).toBe(true);
      expect(parsed!.exif?.map((e) => e.tag)).toEqual([
        TIFF_TAGS.EXPOSURE_TIME,
        TIFF_TAGS.DATETIME_ORIGINAL,
      ]);
      const make = parsed!.ifd0.find((e) => e.tag === TIFF_TAGS.MAKE)!;
      expect(new TextDecoder().decode(make.data)).toBe('Test\0');
    });

    it('rewrites without GPS, without the thumbnail, with orientation reset and storage tags dropped', () => {
      const rewritten = rewriteExif(parseExif(tiff)!);
      const again = parseExif(rewritten);
      expect(again).not.toBeNull();
      expect(again!.littleEndian).toBe(le);
      expect(again!.orientation).toBe(1);
      expect(again!.gps).toBeNull();
      expect(exifHasGps(again!)).toBe(false);
      expect(again!.ifd0.map((e) => e.tag)).toEqual([
        TIFF_TAGS.MAKE,
        TAG.ORIENTATION,
        TAG.EXIF_IFD,
      ]);
      const exposureAgain = again!.exif!.find((e) => e.tag === TIFF_TAGS.EXPOSURE_TIME)!;
      expect(Array.from(exposureAgain.data)).toEqual(exposure.data);
      const date = again!.exif!.find((e) => e.tag === TIFF_TAGS.DATETIME_ORIGINAL)!;
      expect(new TextDecoder().decode(date.data)).toBe('2026:09:02 12:00:00\0');
      // No IFD1 chained after IFD0, and no GPS coordinates left anywhere in the bytes.
      const ifd0Next = 8 + 2 + again!.ifd0.length * 12;
      expect(Array.from(rewritten.slice(ifd0Next, ifd0Next + 4))).toEqual([0, 0, 0, 0]);
      expect(rewritten.join(',')).not.toContain(new Array(24).fill(7).join(','));
    });

    it('keeps GPS when asked', () => {
      const rewritten = rewriteExif(parseExif(tiff)!, { keepGps: true });
      const again = parseExif(rewritten)!;
      expect(exifHasGps(again)).toBe(true);
      expect(again.gps!.map((e) => e.tag)).toEqual([TIFF_TAGS.GPS_VERSION, TIFF_TAGS.GPS_LATITUDE]);
      expect(Array.from(again.gps!.find((e) => e.tag === TIFF_TAGS.GPS_LATITUDE)!.data)).toEqual(
        GPS_LAT.data
      );
    });

    it('is stable under a second rewrite', () => {
      const once = rewriteExif(parseExif(tiff)!);
      const twice = rewriteExif(parseExif(once)!);
      expect(Array.from(twice)).toEqual(Array.from(once));
    });
  });
}

describe('parseExif edge cases', () => {
  it('rejects non-TIFF input', () => {
    expect(parseExif(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(parseExif(Uint8Array.from(ascii('Exif\0II*')))).toBeNull();
  });

  it('survives truncated tables and out-of-range value offsets', () => {
    const tiff = buildTiff(
      true,
      [MAKE],
      [rational(true, TIFF_TAGS.EXPOSURE_TIME, [[1, 60]])],
      null
    );
    expect(parseExif(tiff.slice(0, 12))).toBeNull();
    const corrupted = tiff.slice();
    corrupted[8 + 2 + 8] = 0xff; // push Make's value offset far out of range
    corrupted[8 + 2 + 9] = 0xff;
    const parsed = parseExif(corrupted)!;
    expect(parsed.ifd0.find((e) => e.tag === TIFF_TAGS.MAKE)).toBeUndefined();
  });

  it('reads numeric entries in either byte order', () => {
    const parsed = parseExif(
      buildTiff(false, [short(false, TIFF_TAGS.ORIENTATION, 6)], null, null)
    )!;
    expect(entryAsNumber(parsed.ifd0[0]!, false)).toBe(6);
  });
});
