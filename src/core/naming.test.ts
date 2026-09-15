import { describe, expect, it } from 'vitest';
import { baseName, cleanBaseName, outputFileName, savedName } from './naming';

const backslash = String.fromCharCode(92);
const tab = String.fromCharCode(9);
const bell = String.fromCharCode(7);

describe('baseName', () => {
  it('drops the last extension only', () => {
    expect(baseName('photo.jpg')).toBe('photo');
    expect(baseName('photo.12mp.jpg')).toBe('photo.12mp');
    expect(baseName('README')).toBe('README');
    expect(baseName('.hidden')).toBe('.hidden');
  });
});

describe('cleanBaseName', () => {
  it('removes what a file system refuses and tidies the rest', () => {
    expect(cleanBaseName('  holiday   snaps ')).toBe('holiday snaps');
    expect(cleanBaseName(`a/b${backslash}c:d*e?f"g<h>i|j`)).toBe('abcdefghij');
    // Control characters, tabs included, are dropped rather than turned into spaces.
    expect(cleanBaseName(`tab${tab}here${bell}bell`)).toBe('tabherebell');
    expect(cleanBaseName('trailing dots...')).toBe('trailing dots');
    expect(cleanBaseName('trailing space . ')).toBe('trailing space');
    expect(cleanBaseName('keep-dashes_and.dots 2')).toBe('keep-dashes_and.dots 2');
  });

  it('caps the length and can come out empty', () => {
    expect(cleanBaseName('x'.repeat(300))).toHaveLength(120);
    expect(cleanBaseName('???')).toBe('');
    expect(cleanBaseName('   ')).toBe('');
  });
});

describe('outputFileName', () => {
  it('uses the chosen name with the target extension', () => {
    expect(outputFileName('photo.jpg', 'holiday', 'image/webp')).toBe('holiday.webp');
    expect(outputFileName('song.wav', 'take 2', 'audio/mp4')).toBe('take 2.m4a');
  });

  it('falls back to the source name, then to a generic one', () => {
    expect(outputFileName('photo.jpg', null, 'image/png')).toBe('photo.png');
    expect(outputFileName('photo.jpg', '', 'image/png')).toBe('photo.png');
    expect(outputFileName('photo.jpg', '???', 'image/png')).toBe('photo.png');
    expect(outputFileName('???.jpg', '', 'image/png')).toBe('converted.png');
    expect(outputFileName('mislabeled-png.jpg', undefined, 'image/jpeg')).toBe(
      'mislabeled-png.jpg'
    );
  });

  it('cleans a chosen name the same way', () => {
    expect(outputFileName('a.png', 'up/../etc:passwd', 'image/png')).toBe('up..etcpasswd.png');
  });
});

describe('savedName', () => {
  const file = { name: 'clip.webm' };
  it('follows the target until there is a result, then the result', () => {
    expect(savedName({ file, outputName: null, target: null, result: null })).toBeNull();
    expect(savedName({ file, outputName: null, target: 'video/mp4', result: null })).toBe(
      'clip.mp4'
    );
    expect(
      savedName({ file, outputName: 'final', target: 'video/webm', result: { mime: 'video/mp4' } })
    ).toBe('final.mp4');
  });
});
