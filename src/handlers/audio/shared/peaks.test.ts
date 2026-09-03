import { describe, expect, it } from 'vitest';
import { RealFft } from './fft';
import { PeakAccumulator, SpectrogramAccumulator } from './peaks';

const sine = (frames: number, hz: number, rate: number, amplitude = 1) =>
  Float32Array.from(
    { length: frames },
    (_, i) => amplitude * Math.sin((2 * Math.PI * hz * i) / rate)
  );

describe('RealFft', () => {
  it('puts a pure tone in the right bin at about unit magnitude', () => {
    const fft = new RealFft(1024);
    const rate = 1024;
    const out = new Float32Array(fft.bins);
    fft.magnitudes(sine(1024, 64, rate), 0, out);
    let best = 0;
    for (let i = 1; i < out.length; i++) if (out[i]! > out[best]!) best = i;
    expect(best).toBe(64);
    expect(out[64]).toBeGreaterThan(0.9);
    expect(out[64]).toBeLessThan(1.1);
    expect(out[200]).toBeLessThan(0.01);
  });

  it('rejects sizes that are not powers of two', () => {
    expect(() => new RealFft(1000)).toThrow();
  });
});

describe('PeakAccumulator', () => {
  it('keeps min, max and RMS per column across chunked pushes', () => {
    const peaks = new PeakAccumulator(1, 4, 400);
    const data = new Float32Array(400);
    for (let i = 0; i < 400; i++) data[i] = i < 100 ? 0.5 : i < 200 ? -0.25 : i < 300 ? 1 : 0;
    peaks.push([data.subarray(0, 150)], 150);
    peaks.push([data.subarray(150)], 250);
    const loudest = peaks.finish();
    const ch = peaks.channels[0]!;
    expect(Array.from(ch.max)).toEqual([0.5, 0, 1, 0]);
    expect(Array.from(ch.min)).toEqual([0, -0.25, 0, 0]);
    expect(ch.rms[2]).toBeCloseTo(1);
    expect(ch.rms[0]).toBeCloseTo(0.5);
    expect(loudest).toBe(1);
  });

  it('handles stereo planes independently', () => {
    const peaks = new PeakAccumulator(2, 1, 4);
    peaks.push([Float32Array.of(0.1, -0.2, 0.3, 0), Float32Array.of(-0.9, 0.4, 0, 0)], 4);
    expect(peaks.finish()).toBeCloseTo(0.9);
    expect(peaks.channels[0]!.max[0]).toBeCloseTo(0.3);
    expect(peaks.channels[1]!.min[0]).toBeCloseTo(-0.9);
  });
});

describe('SpectrogramAccumulator', () => {
  it('lights the tone bin in every column, whatever the chunking', () => {
    const rate = 8192;
    const frames = rate * 2;
    const spec = new SpectrogramAccumulator(1024, 8, frames);
    const tone = sine(frames, 512, rate); // bin 64 at 1024-point FFT over 8192 Hz
    for (let at = 0; at < frames; at += 700)
      spec.push(tone.subarray(at, Math.min(frames, at + 700)));
    spec.finish();
    for (let column = 0; column < spec.columns; column++) {
      const base = column * spec.bins;
      let best = 0;
      for (let b = 1; b < spec.bins; b++)
        if (spec.data[base + b]! > spec.data[base + best]!) best = b;
      expect(best).toBe(64);
      expect(spec.data[base + 64]).toBeGreaterThan(0.8);
    }
  });
});
