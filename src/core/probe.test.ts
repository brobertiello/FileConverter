import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { exifHasThumbnail, probeImageBytes, sniffAlpha } from './probe';

const fixture = (name: string) =>
  readFile(fileURLToPath(new URL(`../../fixtures/images/${name}`, import.meta.url)));

const png = (colourType: number, chunks: string[] = []) => {
  const bytes = [
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    0,
    0,
    0,
    13,
    0x49,
    0x48,
    0x44,
    0x52,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    1,
    8,
    colourType,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ];
  for (const type of chunks) {
    bytes.push(0, 0, 0, 0, ...[...type].map((c) => c.charCodeAt(0)), 0, 0, 0, 0);
  }
  return new Uint8Array(bytes);
};

describe('sniffAlpha', () => {
  it('reads the PNG colour type and the tRNS chunk', () => {
    expect(sniffAlpha(png(6), 'image/png')).toBe('present');
    expect(sniffAlpha(png(4), 'image/png')).toBe('present');
    expect(sniffAlpha(png(2, ['tRNS', 'IDAT']), 'image/png')).toBe('present');
    expect(sniffAlpha(png(2, ['IDAT', 'IEND']), 'image/png')).toBe('absent');
  });

  it('reads the WebP VP8X and VP8L alpha flags', () => {
    const webp = (chunk: string, flagByte: number, at: number) => {
      const bytes = new Uint8Array(40);
      bytes.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], 0);
      bytes.set(
        [...chunk].map((c) => c.charCodeAt(0)),
        12
      );
      bytes[at] = flagByte;
      return bytes;
    };
    expect(sniffAlpha(webp('VP8X', 0x10, 20), 'image/webp')).toBe('present');
    expect(sniffAlpha(webp('VP8X', 0x00, 20), 'image/webp')).toBe('absent');
    expect(sniffAlpha(webp('VP8L', 0x10, 24), 'image/webp')).toBe('present');
    expect(sniffAlpha(webp('VP8 ', 0, 20), 'image/webp')).toBe('absent');
  });

  it('finds a GIF transparency flag and reports what it cannot know', () => {
    const gif = new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0x21, 0xf9, 0x04, 0x01, 0, 0, 0, 0,
    ]);
    expect(sniffAlpha(gif, 'image/gif')).toBe('present');
    gif[13] = 0;
    expect(sniffAlpha(gif, 'image/gif')).toBe('absent');
    expect(sniffAlpha(new Uint8Array(64), 'image/jpeg')).toBe('absent');
    expect(sniffAlpha(new Uint8Array(64), 'image/avif')).toBe('unknown');
    expect(sniffAlpha(new Uint8Array(0), 'image/svg+xml')).toBe('present');
  });
});

describe('exifHasThumbnail', () => {
  it('detects an IFD1 with a JPEG thumbnail pointer', () => {
    // Little-endian TIFF: header, IFD0 with no entries pointing at IFD1, IFD1 with tag 0x0201.
    const tiff = new Uint8Array([
      0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0, 0, 0, 14, 0, 0, 0, 1, 0, 0x01, 0x02, 4, 0, 1, 0, 0, 0, 40,
      0, 0, 0, 0, 0, 0, 0,
    ]);
    expect(exifHasThumbnail(tiff)).toBe(true);
    const noNext = new Uint8Array(tiff);
    noNext.set([0, 0, 0, 0], 10);
    expect(exifHasThumbnail(noNext)).toBe(false);
    expect(exifHasThumbnail(new Uint8Array(4))).toBe(false);
  });
});

describe('probeImageBytes', () => {
  it('reports the rotated, geotagged, P3 JPEG fixture', async () => {
    const facts = probeImageBytes(
      new Uint8Array(await fixture('portrait-orientation6-p3-gps.jpg')),
      'image/jpeg'
    );
    expect(facts).toMatchObject({
      kind: 'image',
      alpha: 'absent',
      exif: true,
      gps: true,
      icc: true,
      orientation: 6,
    });
  });

  it('reports the transparent PNG fixture', async () => {
    const facts = probeImageBytes(new Uint8Array(await fixture('pattern.png')), 'image/png');
    expect(facts.alpha).toBe('present');
    expect(facts.exif).toBe(false);
  });
});
