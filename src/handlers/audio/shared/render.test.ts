import { describe, expect, it } from 'vitest';
import type { ChannelPeaks } from './peaks';
import { colorAt, renderSpectrogram, renderWaveform, waveformSvg } from './render';

const px = (image: { data: Uint8ClampedArray; width: number }, x: number, y: number) =>
  Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4));

const ramp = (columns: number): ChannelPeaks => ({
  max: Float32Array.from({ length: columns }, (_, x) => (x / (columns - 1)) * 0.5),
  min: Float32Array.from({ length: columns }, (_, x) => -(x / (columns - 1)) * 0.5),
  rms: new Float32Array(columns),
});

describe('renderWaveform', () => {
  it('paints the span between min and max, normalised to the loudest peak', () => {
    const { image, gain } = renderWaveform(10, 21, [ramp(10)], 0.5, {
      color: '#ff0000',
      background: '#000000',
    });
    expect(gain).toBe(2);
    // The last column reaches (almost) the full height; the first is a single centre pixel.
    expect(px(image, 9, 1)).toEqual([255, 0, 0, 255]);
    expect(px(image, 9, 19)).toEqual([255, 0, 0, 255]);
    expect(px(image, 0, 10)).toEqual([255, 0, 0, 255]);
    expect(px(image, 0, 2)).toEqual([0, 0, 0, 255]);
  });

  it('leaves a transparent background transparent and can skip normalisation', () => {
    const { image, gain } = renderWaveform(4, 9, [ramp(4)], 0.5, {
      background: 'transparent',
      normalize: false,
    });
    expect(gain).toBe(1);
    expect(px(image, 0, 0)).toEqual([0, 0, 0, 0]);
  });

  it('stacks channels into lanes', () => {
    const { image } = renderWaveform(4, 40, [ramp(4), ramp(4)], 0.5, {
      color: '#00ff00',
      background: '#000000',
    });
    expect(px(image, 3, 10)).toEqual([0, 255, 0, 255]); // first lane
    expect(px(image, 3, 30)).toEqual([0, 255, 0, 255]); // second lane
    expect(px(image, 3, 20)).toEqual([0, 0, 0, 255]); // the gap between them
  });
});

describe('waveformSvg', () => {
  it('writes one closed path per channel over an optional background', () => {
    const svg = waveformSvg(4, 10, [ramp(4)], 0.5, { color: '#123456', background: '#ffffff' });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="10"')).toBe(
      true
    );
    expect(svg).toContain('<rect width="4" height="10" fill="#ffffff"/>');
    expect(svg).toContain('fill="#123456"');
    expect(svg).toMatch(/<path d="M0,5 L1,[\d.]+ L2,[\d.]+ L3,[\d.]+ L3,[\d.]+ .* Z"/);
    expect(waveformSvg(4, 10, [ramp(4)], 0.5, { background: 'transparent' })).not.toContain(
      '<rect'
    );
    expect(waveformSvg(4, 10, [ramp(4)], 0.5, { style: 'line' })).toContain('<polyline');
    expect(waveformSvg(6, 10, [ramp(6)], 0.5, { style: 'bars' })).toContain('h2v');
  });
});

describe('renderSpectrogram', () => {
  it('maps magnitude to the colour map with loud bins bright and silence dark', () => {
    const bins = 8;
    const columns = 2;
    const data = new Float32Array(bins * columns);
    data[0 * bins + 2] = 1; // column 0, bin 2 loud
    const image = renderSpectrogram(2, 8, data, bins, 16, {
      colorMap: 'gray',
      logFrequency: false,
    });
    // Row for bin 2 (bins go 0..7 bottom to top): row = 7 - 2 = 5.
    expect(px(image, 0, 5)).toEqual([255, 255, 255, 255]);
    expect(px(image, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(px(image, 1, 5)).toEqual([0, 0, 0, 255]);
  });

  it('interpolates colour maps', () => {
    expect(colorAt('gray', 0.5)).toEqual([128, 128, 128, 255]);
    expect(colorAt('magma', 0)).toEqual([0, 0, 4, 255]);
    expect(colorAt('viridis', 1)).toEqual([253, 231, 37, 255]);
    expect(colorAt('magma', 2)).toEqual([252, 253, 191, 255]);
  });
});
