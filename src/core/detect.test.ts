import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { detectType } from './detect';

const fixture = async (relative: string): Promise<Blob> => {
  const bytes = await readFile(new URL(`../../fixtures/${relative}`, import.meta.url));
  return new Blob([bytes]);
};

const text = (value: string): Blob => new Blob([new TextEncoder().encode(value)]);

// 'ftyp' box with major brand 'isom': the smallest thing file-type will call an MP4.
const MP4_HEADER = new Blob([
  Uint8Array.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
    0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32,
  ]),
]);

describe('detectType', () => {
  it('detects a PNG from magic bytes', async () => {
    const detection = await detectType(await fixture('images/pixel.png'), 'pixel.png');
    expect(detection).toMatchObject({
      mime: 'image/png',
      source: 'magic',
      extensionMismatch: false,
    });
  });

  it('trusts the bytes over the extension and reports the mismatch', async () => {
    const detection = await detectType(
      await fixture('images/mislabeled-png.jpg'),
      'mislabeled-png.jpg'
    );
    expect(detection).toMatchObject({
      mime: 'image/png',
      source: 'magic',
      claimedMime: 'image/jpeg',
      extensionMismatch: true,
    });
  });

  it('normalizes detector spellings to the canonical MIME', async () => {
    const detection = await detectType(MP4_HEADER, 'clip.mp4');
    expect(detection.mime).toBe('video/mp4');
    expect(detection.source).toBe('magic');
  });

  it('normalizes the Matroska spelling file-type uses', async () => {
    const mkv = new Blob([
      await readFile(new URL('../../fixtures/video/clip-two-audio.mkv', import.meta.url)),
    ]);
    const detection = await detectType(mkv, 'clip.mkv');
    expect(detection).toMatchObject({
      mime: 'video/x-matroska',
      source: 'magic',
      extensionMismatch: false,
    });
  });

  it('sniffs SVG, which has no magic bytes', async () => {
    const svg = text(
      '<?xml version="1.0"?>\n<!-- hi -->\n<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    );
    const detection = await detectType(svg, 'icon.svg');
    expect(detection).toMatchObject({
      mime: 'image/svg+xml',
      source: 'sniff',
      extensionMismatch: false,
    });
  });

  it('falls back to the extension only when the bytes say nothing', async () => {
    const detection = await detectType(text('definitely not a media file\n'.repeat(4)), 'song.mp3');
    expect(detection).toMatchObject({
      mime: 'audio/mpeg',
      source: 'extension',
      extensionMismatch: false,
    });
  });

  it('gives up cleanly on unknown bytes with an unknown extension', async () => {
    const detection = await detectType(text('nothing to see here'), 'notes.xyz');
    expect(detection).toMatchObject({
      mime: null,
      source: 'none',
      claimedMime: null,
      extensionMismatch: false,
    });
  });

  it('does not let a wrong extension override a sniffed SVG', async () => {
    const detection = await detectType(
      text('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      'logo.png'
    );
    expect(detection).toMatchObject({
      mime: 'image/svg+xml',
      claimedMime: 'image/png',
      extensionMismatch: true,
    });
  });
});
