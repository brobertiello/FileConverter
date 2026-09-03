import type { SpectrogramOptions, WaveformOptions } from '../../../core/types';
import { parseColor } from '../../image/shared/pixels';
import type { RgbaImage } from '../../image/shared/types';
import type { ChannelPeaks } from './peaks';

/**
 * Turns peaks and spectra into pixels, with no canvas involved: plain loops over an RGBA
 * buffer, so the drawing is deterministic and unit-tested in Node. The SVG writer takes the
 * same peaks and emits a path, which is the one output no other converter here can make.
 */

export type Rgba = [number, number, number, number];

export function parseRgba(css: string | undefined, fallback: Rgba): Rgba {
  if (!css) return fallback;
  if (css.trim() === 'transparent') return [0, 0, 0, 0];
  const [r, g, b] = parseColor(css);
  return [r, g, b, 255];
}

export const WAVEFORM_DEFAULTS: Required<WaveformOptions> = {
  style: 'filled',
  color: '#38bdf8',
  background: '#0f172a',
  channels: 'mixed',
  normalize: true,
};

export const SPECTROGRAM_DEFAULTS: Required<SpectrogramOptions> = {
  window: 2048,
  colorMap: 'magma',
  logFrequency: true,
};

export interface RenderedWaveform {
  image: RgbaImage;
  /** Scale that was applied to the peaks (1 when not normalised). */
  gain: number;
}

function fill(image: RgbaImage, color: Rgba): void {
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = color[0];
    data[i + 1] = color[1];
    data[i + 2] = color[2];
    data[i + 3] = color[3];
  }
}

function span(image: RgbaImage, x: number, y0: number, y1: number, color: Rgba): void {
  if (x < 0 || x >= image.width) return;
  const top = Math.max(0, Math.min(y0, y1));
  const bottom = Math.min(image.height - 1, Math.max(y0, y1));
  for (let y = top; y <= bottom; y++) {
    const i = (y * image.width + x) * 4;
    image.data[i] = color[0];
    image.data[i + 1] = color[1];
    image.data[i + 2] = color[2];
    image.data[i + 3] = color[3];
  }
}

/** Lane geometry for one channel when channels are stacked. */
function lanes(height: number, count: number): Array<{ top: number; height: number }> {
  const gap = count > 1 ? Math.max(2, Math.round(height * 0.03)) : 0;
  const laneHeight = Math.floor((height - gap * (count - 1)) / count);
  return Array.from({ length: count }, (_, i) => ({
    top: i * (laneHeight + gap),
    height: laneHeight,
  }));
}

/**
 * Draws peaks (one entry per pixel column) into a fresh image. `peaks` has one channel when
 * mixed; stacked channels each get a lane.
 */
export function renderWaveform(
  width: number,
  height: number,
  peaks: readonly ChannelPeaks[],
  loudest: number,
  options: WaveformOptions | undefined
): RenderedWaveform {
  const settings: Required<WaveformOptions> = { ...WAVEFORM_DEFAULTS, ...compactOptions(options) };
  const image: RgbaImage = { data: new Uint8ClampedArray(width * height * 4), width, height };
  fill(image, parseRgba(settings.background, [15, 23, 42, 255]));
  const color = parseRgba(settings.color, [56, 189, 248, 255]);
  const gain = settings.normalize && loudest > 0 ? 1 / loudest : 1;
  const laneList = lanes(height, peaks.length);

  peaks.forEach((channel, laneIndex) => {
    const lane = laneList[laneIndex]!;
    const mid = lane.top + (lane.height - 1) / 2;
    const half = (lane.height / 2) * 0.96;
    const yOf = (value: number) => Math.round(mid - Math.max(-1, Math.min(1, value * gain)) * half);
    for (let x = 0; x < width; x++) {
      const max = channel.max[x] ?? 0;
      const min = channel.min[x] ?? 0;
      switch (settings.style) {
        case 'bars': {
          // Two-pixel bars with a one-pixel gap; the bar is symmetric like a level meter.
          if (x % 3 === 2) break;
          const amp = Math.max(Math.abs(max), Math.abs(min));
          span(image, x, yOf(amp), yOf(-amp), color);
          break;
        }
        case 'line': {
          const prevMax = channel.max[x - 1] ?? max;
          const prevMin = channel.min[x - 1] ?? min;
          span(image, x, yOf(prevMax), yOf(max), color);
          span(image, x, yOf(prevMin), yOf(min), color);
          break;
        }
        case 'mirror': {
          const amp = Math.max(Math.abs(max), Math.abs(min));
          span(image, x, yOf(amp), yOf(-amp), color);
          break;
        }
        default: {
          const top = yOf(max);
          const bottom = yOf(min);
          span(image, x, top, bottom === top ? top : bottom, color);
        }
      }
    }
  });
  return { image, gain };
}

const round = (n: number) => Math.round(n * 10) / 10;

/** The same waveform as scalable vector paths. */
export function waveformSvg(
  width: number,
  height: number,
  peaks: readonly ChannelPeaks[],
  loudest: number,
  options: WaveformOptions | undefined
): string {
  const settings: Required<WaveformOptions> = { ...WAVEFORM_DEFAULTS, ...compactOptions(options) };
  const gain = settings.normalize && loudest > 0 ? 1 / loudest : 1;
  const laneList = lanes(height, peaks.length);
  const background =
    settings.background.trim() === 'transparent'
      ? ''
      : `<rect width="${width}" height="${height}" fill="${settings.background}"/>`;
  const shapes = peaks
    .map((channel, laneIndex) => {
      const lane = laneList[laneIndex]!;
      const mid = lane.top + lane.height / 2;
      const half = (lane.height / 2) * 0.96;
      const yOf = (value: number) => round(mid - Math.max(-1, Math.min(1, value * gain)) * half);
      const amp = (x: number) =>
        Math.max(Math.abs(channel.max[x] ?? 0), Math.abs(channel.min[x] ?? 0));
      if (settings.style === 'bars') {
        const bars: string[] = [];
        for (let x = 0; x < width; x += 3) {
          const top = yOf(amp(x));
          const bottom = yOf(-amp(x));
          bars.push(`M${x},${top}h2v${round(Math.max(1, bottom - top))}h-2z`);
        }
        return `<path d="${bars.join('')}" fill="${settings.color}"/>`;
      }
      if (settings.style === 'line') {
        const top = Array.from({ length: width }, (_, x) => `${x},${yOf(channel.max[x] ?? 0)}`);
        const bottom = Array.from({ length: width }, (_, x) => `${x},${yOf(channel.min[x] ?? 0)}`);
        return `<polyline points="${top.join(' ')}" fill="none" stroke="${settings.color}" stroke-width="1.5"/><polyline points="${bottom.join(' ')}" fill="none" stroke="${settings.color}" stroke-width="1.5"/>`;
      }
      const upper: string[] = [];
      const lower: string[] = [];
      for (let x = 0; x < width; x++) {
        const hi = settings.style === 'mirror' ? amp(x) : (channel.max[x] ?? 0);
        const lo = settings.style === 'mirror' ? -amp(x) : (channel.min[x] ?? 0);
        upper.push(`${x},${yOf(hi)}`);
        lower.push(`${x},${yOf(lo)}`);
      }
      return `<path d="M${upper.join(' L')} L${lower.reverse().join(' L')} Z" fill="${settings.color}"/>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${background}${shapes}</svg>`;
}

type Stop = [t: number, r: number, g: number, b: number];

const COLOR_MAPS: Record<NonNullable<SpectrogramOptions['colorMap']>, Stop[]> = {
  magma: [
    [0, 0, 0, 4],
    [0.25, 80, 18, 123],
    [0.5, 182, 54, 121],
    [0.75, 251, 136, 97],
    [1, 252, 253, 191],
  ],
  viridis: [
    [0, 68, 1, 84],
    [0.25, 59, 82, 139],
    [0.5, 33, 145, 140],
    [0.75, 94, 201, 98],
    [1, 253, 231, 37],
  ],
  gray: [
    [0, 0, 0, 0],
    [1, 255, 255, 255],
  ],
};

export function colorAt(map: NonNullable<SpectrogramOptions['colorMap']>, t: number): Rgba {
  const stops = COLOR_MAPS[map];
  const v = Math.max(0, Math.min(1, t));
  for (let i = 1; i < stops.length; i++) {
    const [t1, r1, g1, b1] = stops[i]!;
    if (v <= t1) {
      const [t0, r0, g0, b0] = stops[i - 1]!;
      const f = t1 === t0 ? 0 : (v - t0) / (t1 - t0);
      return [
        Math.round(r0 + (r1 - r0) * f),
        Math.round(g0 + (g1 - g0) * f),
        Math.round(b0 + (b1 - b0) * f),
        255,
      ];
    }
  }
  const last = stops[stops.length - 1]!;
  return [last[1], last[2], last[3], 255];
}

/** Quietest level shown, in dB below full scale. */
export const SPECTROGRAM_FLOOR_DB = -90;

/**
 * Paints a spectrogram: time left to right, frequency bottom to top, magnitude in dB mapped
 * onto the colour map. A logarithmic axis spreads the bins the ear cares about.
 */
export function renderSpectrogram(
  width: number,
  height: number,
  data: Float32Array,
  bins: number,
  sampleRate: number,
  options: SpectrogramOptions | undefined
): RgbaImage {
  const settings: Required<SpectrogramOptions> = {
    ...SPECTROGRAM_DEFAULTS,
    ...compactOptions(options),
  };
  const image: RgbaImage = { data: new Uint8ClampedArray(width * height * 4), width, height };
  const nyquist = sampleRate / 2;
  const minHz = 20;
  const binFor = (row: number): number => {
    // row 0 is the top of the picture (highest frequency).
    const t = 1 - row / Math.max(1, height - 1);
    const hz = settings.logFrequency ? minHz * Math.pow(nyquist / minHz, t) : t * nyquist;
    return Math.min(bins - 1, Math.max(0, Math.round((hz / nyquist) * (bins - 1))));
  };
  const rowBins = Array.from({ length: height }, (_, row) => binFor(row));
  const columns = data.length / bins;
  for (let x = 0; x < width; x++) {
    const column = Math.min(columns - 1, Math.floor((x / width) * columns));
    const base = column * bins;
    for (let y = 0; y < height; y++) {
      const magnitude = data[base + rowBins[y]!] ?? 0;
      const db = 20 * Math.log10(magnitude + 1e-9);
      const t = (db - SPECTROGRAM_FLOOR_DB) / -SPECTROGRAM_FLOOR_DB;
      const [r, g, b] = colorAt(settings.colorMap, t);
      const i = (y * width + x) * 4;
      image.data[i] = r;
      image.data[i + 1] = g;
      image.data[i + 2] = b;
      image.data[i + 3] = 255;
    }
  }
  return image;
}

function compactOptions<T extends object>(value: T | undefined): Partial<T> {
  const out: Partial<T> = {};
  if (!value) return out;
  for (const key of Object.keys(value) as Array<keyof T>) {
    if (value[key] !== undefined) out[key] = value[key];
  }
  return out;
}
