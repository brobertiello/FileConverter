import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { capturedAt, orderParts } from './sequence';

const fixture = (name: string) =>
  new Uint8Array(
    readFileSync(fileURLToPath(new URL(`../../../../fixtures/images/${name}`, import.meta.url)))
  );

describe('orderParts', () => {
  const parts = [
    { name: 'IMG_10.jpg', captured: '2024:05:01 10:00:00' },
    { name: 'IMG_2.jpg', captured: null },
    { name: 'IMG_1.jpg', captured: '2024:05:01 09:00:00' },
  ];

  it('sorts naturally by name, so 2 comes before 10', () => {
    expect(orderParts(parts, 'name').map((p) => p.name)).toEqual([
      'IMG_1.jpg',
      'IMG_2.jpg',
      'IMG_10.jpg',
    ]);
  });

  it('keeps the added order untouched', () => {
    expect(orderParts(parts, 'added').map((p) => p.name)).toEqual([
      'IMG_10.jpg',
      'IMG_2.jpg',
      'IMG_1.jpg',
    ]);
  });

  it('sorts by capture time, with undated images last by name', () => {
    expect(orderParts(parts, 'captured').map((p) => p.name)).toEqual([
      'IMG_1.jpg',
      'IMG_10.jpg',
      'IMG_2.jpg',
    ]);
  });
});

describe('capturedAt', () => {
  it('reads DateTimeOriginal from a JPEG with EXIF and nothing from one without', () => {
    expect(capturedAt(fixture('portrait-orientation6-p3-gps.jpg'), 'image/jpeg')).toMatch(
      /^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/
    );
    expect(capturedAt(fixture('pattern.jpg'), 'image/jpeg')).toBeNull();
    expect(capturedAt(fixture('pattern.png'), 'image/png')).toBeNull();
  });
});
