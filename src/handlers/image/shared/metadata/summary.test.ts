import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildDisplayP3Profile } from '../../../../../tests/support/icc';
import { buildTiff, bytesEntry, rational, text } from '../../../../../tests/support/tiff-builder';
import { readImageMetadata } from './index';
import { parseExif } from './exif';
import { describeIcc, exifGpsPosition, formatPosition, summarizeExif } from './summary';

const fixture = (name: string) =>
  readFile(fileURLToPath(new URL(`../../../../../fixtures/images/${name}`, import.meta.url)));

describe('metadata summaries', () => {
  it('lists the recognisable EXIF fields of the fixture photo', async () => {
    const bytes = new Uint8Array(await fixture('portrait-orientation6-p3-gps.jpg'));
    const parsed = parseExif(readImageMetadata(bytes, 'image/jpeg').exif!)!;
    const items = summarizeExif(parsed);
    const byLabel = Object.fromEntries(items.map((item) => [item.label, item.value]));
    expect(byLabel['Camera']).toContain('FixtureCam');
    expect(byLabel['Orientation tag']).toBe('6');
    expect(items.length).toBeGreaterThanOrEqual(2);
  });

  it('reads the GPS position as decimal degrees, even when only half of it is there', async () => {
    const bytes = new Uint8Array(await fixture('portrait-orientation6-p3-gps.jpg'));
    const parsed = parseExif(readImageMetadata(bytes, 'image/jpeg').exif!)!;
    // The fixture writes a latitude (35° 12' 34.56" N) and no longitude.
    const partial = exifGpsPosition(parsed)!;
    expect(partial.latitude).toBeCloseTo(35.2096, 3);
    expect(partial.longitude).toBeUndefined();
    expect(formatPosition(partial)).toBe('35.20960° N, longitude missing');

    const tiff = buildTiff(
      true,
      [],
      null,
      [
        text(0x0001, 'S'),
        rational(true, 0x0002, [
          [33, 1],
          [52, 1],
          [768, 100],
        ]),
        text(0x0003, 'E'),
        rational(true, 0x0004, [
          [151, 1],
          [12, 1],
          [3348, 100],
        ]),
        bytesEntry(0x0005, [0]),
        rational(true, 0x0006, [[12, 1]]),
      ],
      false
    );
    const full = exifGpsPosition(parseExif(tiff)!)!;
    expect(full.latitude).toBeCloseTo(-33.8688, 3);
    expect(full.longitude).toBeCloseTo(151.2093, 3);
    expect(formatPosition(full)).toBe('33.86880° S, 151.20930° E, 12 m');
  });

  it('names an ICC profile from its desc tag', () => {
    const info = describeIcc(buildDisplayP3Profile());
    expect(info.description).toBe('Fixture Display P3');
    expect(info.colorSpace).toBe('RGB');
    expect(info.bytes).toBeGreaterThan(128);
    expect(describeIcc(new Uint8Array(10)).description).toBeNull();
  });
});
