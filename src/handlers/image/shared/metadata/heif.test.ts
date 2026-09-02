import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { ascii, concat, u16BE, u32BE } from './bytes';
import { extractHeifMetadata } from './heif';
import { readImageMetadata } from './index';

/* A minimal HEIF box builder: enough structure for iinf/iloc/iprp to be exercised. */
const box = (type: string, ...payload: Array<Uint8Array | number[]>) => {
  const body = concat(payload);
  return concat([u32BE(8 + body.length), ascii(type), body]);
};
const fullBox = (
  type: string,
  version: number,
  flags: number,
  ...payload: Array<Uint8Array | number[]>
) => box(type, [version, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff], ...payload);

const ICC = new Uint8Array(200).map((_, i) => (i * 13) & 0xff);
const TIFF = concat([
  ascii('MM'),
  [0, 42],
  u32BE(8),
  [0, 0],
  u32BE(0),
  ascii('exif payload bytes'),
]);
const EXIF_ITEM = concat([u32BE(6), ascii('Exif\0\0'), TIFF]); // 4-byte offset points past "Exif\0\0"

function buildHeif(exifOffset: number): Uint8Array {
  const ftyp = box('ftyp', ascii('heic'), u32BE(0), ascii('mif1'), ascii('heic'));
  const meta = fullBox(
    'meta',
    0,
    0,
    fullBox('hdlr', 0, 0, u32BE(0), ascii('pict'), new Uint8Array(13)),
    fullBox('pitm', 0, 0, u16BE(1)),
    fullBox(
      'iinf',
      0,
      0,
      u16BE(2),
      fullBox('infe', 2, 0, u16BE(1), u16BE(0), ascii('hvc1'), [0]),
      fullBox('infe', 2, 0, u16BE(2), u16BE(0), ascii('Exif'), [0])
    ),
    // iloc v0: offset_size 4, length_size 4, base_offset_size 0; one item (id 2) with one extent.
    fullBox(
      'iloc',
      0,
      0,
      [0x44, 0x00],
      u16BE(1),
      u16BE(2),
      u16BE(0),
      u16BE(1),
      u32BE(exifOffset),
      u32BE(EXIF_ITEM.length)
    ),
    box(
      'iprp',
      box(
        'ipco',
        fullBox('ispe', 0, 0, u32BE(64), u32BE(48)),
        box('colr', ascii('nclx'), u16BE(1), u16BE(13), u16BE(6), [0x80]),
        box('colr', ascii('prof'), ICC)
      ),
      // ipma v0 flags 0: item 1 → properties 1, 2, 3 (1-based).
      fullBox('ipma', 0, 0, u32BE(1), u16BE(1), [3], [1, 2, 3])
    )
  );
  const mdat = box('mdat', EXIF_ITEM);
  return concat([ftyp, meta, mdat]);
}

describe('extractHeifMetadata', () => {
  it('finds the Exif item through iinf/iloc and the ICC profile through ipco/ipma', () => {
    const probe = buildHeif(0);
    const exifOffset = probe.length - EXIF_ITEM.length; // mdat payload sits at the end
    const heif = buildHeif(exifOffset);
    const meta = extractHeifMetadata(heif);
    expect(meta.animated).toBe(false);
    expect(Array.from(meta.exif!)).toEqual(Array.from(TIFF));
    expect(Array.from(meta.icc!)).toEqual(Array.from(ICC));
  });

  it('reports nothing for garbage and for HEIC files without metadata', async () => {
    expect(extractHeifMetadata(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]))).toEqual({
      exif: null,
      icc: null,
      animated: false,
    });
    const rainbow = new Uint8Array(
      await readFile(
        new URL('../../../../../fixtures/images/rainbow-451x461.heic', import.meta.url)
      )
    );
    const meta = extractHeifMetadata(rainbow);
    expect(meta.animated).toBe(false);
    expect(meta.exif).toBeNull();
  });

  it('is wired into readImageMetadata with orientation forced to 1', () => {
    const probe = buildHeif(0);
    const heif = buildHeif(probe.length - EXIF_ITEM.length);
    const meta = readImageMetadata(heif, 'image/heic');
    expect(meta.orientation).toBe(1);
    expect(meta.icc?.length).toBe(ICC.length);
    expect(meta.exif).not.toBeNull();
  });
});

describe('readImageMetadata', () => {
  it('detects animated GIFs by the looping extension', () => {
    const gif = concat([
      ascii('GIF89a'),
      [1, 0, 1, 0, 0, 0, 0],
      [0x21, 0xff, 0x0b],
      ascii('NETSCAPE2.0'),
      [3, 1, 0, 0, 0],
      [0x3b],
    ]);
    expect(readImageMetadata(gif, 'image/gif').animated).toBe(true);
    const still = concat([
      ascii('GIF89a'),
      [1, 0, 1, 0, 0, 0, 0],
      [0x21, 0xf9, 0x04, 0, 0, 0, 0, 0],
      [0x3b],
    ]);
    expect(readImageMetadata(still, 'image/gif').animated).toBe(false);
  });

  it('never throws on truncated input', () => {
    for (const mime of [
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/heic',
      'image/tiff',
      'image/gif',
    ] as const) {
      expect(() => readImageMetadata(new Uint8Array([0xff, 0xd8, 0x89]), mime)).not.toThrow();
    }
  });
});
