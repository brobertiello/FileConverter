import { describe, expect, it } from 'vitest';
import { ascii, concat, crc32, u16BE, u32BE, u32LE } from './bytes';
import { extractJpegMetadata, injectJpegMetadata, readJpegSegments } from './jpeg';
import { extractPngMetadata, injectPngMetadata, readPngChunks } from './png';
import {
  extractWebpMetadata,
  injectWebpMetadata,
  readWebpChunks,
  readWebpBitstreamInfo,
} from './webp';

const FAKE_TIFF = concat([
  ascii('II'),
  [42, 0],
  u32LE(8),
  [0, 0],
  u32LE(0),
  ascii('padding to be long enough'),
]);
const FAKE_ICC = new Uint8Array(300).map((_, i) => (i * 7) & 0xff);

/* ---------- JPEG ---------- */

const seg = (marker: number, payload: Uint8Array | number[]) =>
  concat([[0xff, marker], u16BE(payload.length + 2), payload]);
const JFIF = seg(0xe0, concat([ascii('JFIF\0'), [1, 1, 0, 0, 1, 0, 1, 0, 0]]));
const DQT = seg(0xdb, new Array(65).fill(1));
const SCAN = concat([
  [0xff, 0xda],
  u16BE(8),
  [1, 1, 0, 0, 63, 0],
  [0x12, 0x34, 0xff, 0x00, 0x56],
  [0xff, 0xd9],
]);
const minimalJpeg = () => concat([[0xff, 0xd8], JFIF, DQT, SCAN]);

describe('JPEG segments', () => {
  it('reads segments up to SOS and leaves the scan alone', () => {
    const { segments, scanStart } = readJpegSegments(minimalJpeg());
    expect(segments.map((s) => s.marker)).toEqual([0xe0, 0xdb]);
    expect(scanStart).toBe(2 + JFIF.length + DQT.length);
  });

  it('injects EXIF and ICC after JFIF, and reads them back', () => {
    const { bytes, exifWritten, iccWritten } = injectJpegMetadata(minimalJpeg(), {
      exif: FAKE_TIFF,
      icc: FAKE_ICC,
    });
    expect(exifWritten && iccWritten).toBe(true);
    const { segments } = readJpegSegments(bytes);
    expect(segments.map((s) => s.marker)).toEqual([0xe0, 0xe1, 0xe2, 0xdb]);
    const meta = extractJpegMetadata(bytes);
    expect(Array.from(meta.exif!)).toEqual(Array.from(FAKE_TIFF));
    expect(Array.from(meta.icc!)).toEqual(Array.from(FAKE_ICC));
    // The scan data is untouched at the end.
    expect(Array.from(bytes.slice(-SCAN.length))).toEqual(Array.from(SCAN));
  });

  it('replaces existing metadata instead of duplicating it and splits big profiles into chunks', () => {
    const first = injectJpegMetadata(minimalJpeg(), { exif: FAKE_TIFF, icc: FAKE_ICC }).bytes;
    const bigIcc = new Uint8Array(70_000).fill(9);
    const second = injectJpegMetadata(first, { exif: null, icc: bigIcc }).bytes;
    const { segments } = readJpegSegments(second);
    expect(segments.filter((s) => s.marker === 0xe1)).toHaveLength(0);
    expect(segments.filter((s) => s.marker === 0xe2)).toHaveLength(2);
    expect(extractJpegMetadata(second).icc!.length).toBe(70_000);
    expect(extractJpegMetadata(second).exif).toBeNull();
  });

  it('skips EXIF that cannot fit a segment', () => {
    const huge = new Uint8Array(70_000);
    const result = injectJpegMetadata(minimalJpeg(), { exif: huge });
    expect(result.exifWritten).toBe(false);
    expect(readJpegSegments(result.bytes).segments.map((s) => s.marker)).toEqual([0xe0, 0xdb]);
  });
});

/* ---------- PNG ---------- */

const pngChunk = (type: string, data: Uint8Array | number[]) => {
  const body = concat([ascii(type), data]);
  return concat([u32BE(data.length), body, u32BE(crc32(body))]);
};
const IHDR = pngChunk('IHDR', concat([u32BE(1), u32BE(1), [8, 6, 0, 0, 0]]));
const minimalPng = () =>
  concat([
    [137, 80, 78, 71, 13, 10, 26, 10],
    IHDR,
    pngChunk('sRGB', [0]),
    pngChunk('IDAT', [120, 156, 99, 96, 0, 0, 0, 2, 0, 1]),
    pngChunk('IEND', []),
  ]);

describe('PNG chunks', () => {
  it('parses chunk types', () => {
    expect(readPngChunks(minimalPng()).map((c) => c.type)).toEqual([
      'IHDR',
      'sRGB',
      'IDAT',
      'IEND',
    ]);
  });

  it('injects iCCP and eXIf after IHDR, drops sRGB, and round-trips', () => {
    const { bytes, exifWritten, iccWritten } = injectPngMetadata(minimalPng(), {
      exif: FAKE_TIFF,
      icc: FAKE_ICC,
    });
    expect(exifWritten && iccWritten).toBe(true);
    expect(readPngChunks(bytes).map((c) => c.type)).toEqual([
      'IHDR',
      'iCCP',
      'eXIf',
      'IDAT',
      'IEND',
    ]);
    const meta = extractPngMetadata(bytes);
    expect(Array.from(meta.icc!)).toEqual(Array.from(FAKE_ICC));
    expect(Array.from(meta.exif!)).toEqual(Array.from(FAKE_TIFF));
    expect(meta.animated).toBe(false);
    // CRCs are valid: every chunk's stored CRC matches its body.
    for (const c of readPngChunks(bytes)) {
      const body = bytes.subarray(c.start + 4, c.start + 8 + c.data.length);
      const stored = bytes.subarray(c.start + 8 + c.data.length, c.end);
      expect(Array.from(stored)).toEqual(u32BE(crc32(body)));
    }
  });

  it('flags APNG as animated', () => {
    const apng = concat([
      [137, 80, 78, 71, 13, 10, 26, 10],
      IHDR,
      pngChunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0]),
      pngChunk('IEND', []),
    ]);
    expect(extractPngMetadata(apng).animated).toBe(true);
  });
});

/* ---------- WebP ---------- */

const riffChunk = (id: string, data: Uint8Array | number[]) =>
  concat([ascii(id), u32LE(data.length), data, data.length & 1 ? [0] : []]);
// VP8L header for a 3x2 image with alpha: signature 0x2f then 14 bits width-1, 14 bits height-1, alpha bit, version.
const vp8lHeader = (w: number, h: number, alpha: boolean) => {
  const bits = ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14) | ((alpha ? 1 : 0) << 28);
  return concat([[0x2f], u32LE(bits >>> 0), [0, 0, 0, 0]]);
};
const simpleWebp = (w = 3, h = 2, alpha = true) => {
  const payload = concat([ascii('WEBP'), riffChunk('VP8L', vp8lHeader(w, h, alpha))]);
  return concat([ascii('RIFF'), u32LE(payload.length), payload]);
};

describe('WebP chunks', () => {
  it('parses a simple lossless file and reads its size', () => {
    const chunks = readWebpChunks(simpleWebp(300, 200, false));
    expect(chunks.map((c) => c.fourcc)).toEqual(['VP8L']);
    expect(readWebpBitstreamInfo(chunks)).toEqual({ width: 300, height: 200, alpha: false });
  });

  it('promotes a simple file to VP8X with ICCP and EXIF, and round-trips', () => {
    const { bytes, exifWritten, iccWritten } = injectWebpMetadata(simpleWebp(), {
      exif: FAKE_TIFF,
      icc: FAKE_ICC,
    });
    expect(exifWritten && iccWritten).toBe(true);
    const chunks = readWebpChunks(bytes);
    expect(chunks.map((c) => c.fourcc)).toEqual(['VP8X', 'ICCP', 'VP8L', 'EXIF']);
    const vp8x = chunks[0]!.data;
    expect(vp8x[0]).toBe(0x20 | 0x10 | 0x08); // ICC + alpha + EXIF
    expect(vp8x.length).toBe(10);
    expect(vp8x[4]! | (vp8x[5]! << 8) | (vp8x[6]! << 16)).toBe(2); // width - 1
    expect(vp8x[7]! | (vp8x[8]! << 8) | (vp8x[9]! << 16)).toBe(1); // height - 1
    // RIFF size field equals file length minus 8.
    expect(bytes[4]! | (bytes[5]! << 8) | (bytes[6]! << 16) | (bytes[7]! << 24)).toBe(
      bytes.length - 8
    );
    const meta = extractWebpMetadata(bytes);
    expect(Array.from(meta.icc!)).toEqual(Array.from(FAKE_ICC));
    expect(Array.from(meta.exif!)).toEqual(Array.from(FAKE_TIFF));
    expect(meta.animated).toBe(false);
  });

  it('replaces existing metadata and clears flags when metadata is removed', () => {
    const withMeta = injectWebpMetadata(simpleWebp(), { exif: FAKE_TIFF, icc: FAKE_ICC }).bytes;
    const stripped = injectWebpMetadata(withMeta, { exif: null, icc: null }).bytes;
    const chunks = readWebpChunks(stripped);
    expect(chunks.map((c) => c.fourcc)).toEqual(['VP8X', 'VP8L']);
    expect(chunks[0]!.data[0]).toBe(0x10); // only alpha remains
  });
});
