import { RealFft } from './fft';

/**
 * Streaming reductions of PCM into pictures' worth of numbers. Audio is decoded in chunks that
 * never all fit in memory at once, so both accumulators take frames as they arrive and keep only
 * one number (or one column) per output pixel.
 */

/** Per-column min, max and RMS for one channel; enough for any waveform style. */
export interface ChannelPeaks {
  min: Float32Array;
  max: Float32Array;
  rms: Float32Array;
}

export class PeakAccumulator {
  readonly columns: number;
  readonly channels: ChannelPeaks[];
  private readonly framesPerColumn: number;
  private readonly sumSquares: Float64Array[];
  private readonly counts: Uint32Array;
  private position = 0;

  constructor(channelCount: number, columns: number, totalFrames: number) {
    this.columns = columns;
    this.framesPerColumn = Math.max(1, totalFrames / columns);
    this.channels = Array.from({ length: channelCount }, () => ({
      min: new Float32Array(columns).fill(0),
      max: new Float32Array(columns).fill(0),
      rms: new Float32Array(columns),
    }));
    this.sumSquares = Array.from({ length: channelCount }, () => new Float64Array(columns));
    this.counts = new Uint32Array(columns);
  }

  /** Feeds planar channel data for the next `frames` frames. */
  push(planes: readonly Float32Array[], frames: number): void {
    for (let i = 0; i < frames; i++) {
      const column = Math.min(
        this.columns - 1,
        Math.floor((this.position + i) / this.framesPerColumn)
      );
      this.counts[column] = this.counts[column]! + 1;
      for (let c = 0; c < this.channels.length; c++) {
        const v = planes[c]?.[i] ?? 0;
        const ch = this.channels[c]!;
        if (v < ch.min[column]!) ch.min[column] = v;
        if (v > ch.max[column]!) ch.max[column] = v;
        this.sumSquares[c]![column] = this.sumSquares[c]![column]! + v * v;
      }
    }
    this.position += frames;
  }

  /** Finishes the RMS column and returns the loudest absolute peak across channels. */
  finish(): number {
    let peak = 0;
    for (let c = 0; c < this.channels.length; c++) {
      const ch = this.channels[c]!;
      for (let x = 0; x < this.columns; x++) {
        const count = this.counts[x]!;
        ch.rms[x] = count > 0 ? Math.sqrt(this.sumSquares[c]![x]! / count) : 0;
        peak = Math.max(peak, Math.abs(ch.min[x]!), Math.abs(ch.max[x]!));
      }
    }
    return peak;
  }
}

/**
 * Magnitude spectrogram, `columns` wide, with `bins` frequency bins per column (the FFT's).
 * Frames are windowed with hop = window / 2; the loudest FFT frame that lands in a column wins
 * so short sounds do not vanish when many frames share one pixel column.
 */
export class SpectrogramAccumulator {
  readonly columns: number;
  readonly bins: number;
  readonly data: Float32Array;
  private readonly fft: RealFft;
  private readonly hop: number;
  private readonly framesPerColumn: number;
  private readonly buffer: Float32Array;
  private buffered = 0;
  private position = 0;
  private readonly scratch: Float32Array;

  constructor(windowSize: number, columns: number, totalFrames: number) {
    this.fft = new RealFft(windowSize);
    this.columns = columns;
    this.bins = this.fft.bins;
    this.hop = windowSize / 2;
    this.framesPerColumn = Math.max(1, totalFrames / columns);
    this.data = new Float32Array(columns * this.bins);
    this.buffer = new Float32Array(windowSize * 4);
    this.scratch = new Float32Array(this.bins);
  }

  /** Feeds mono samples (mix channels down before calling). */
  push(mono: Float32Array): void {
    let offset = 0;
    while (offset < mono.length) {
      const room = this.buffer.length - this.buffered;
      const take = Math.min(room, mono.length - offset);
      this.buffer.set(mono.subarray(offset, offset + take), this.buffered);
      this.buffered += take;
      offset += take;
      this.drain(false);
    }
  }

  private drain(final: boolean): void {
    const n = this.fft.size;
    let start = 0;
    while (start + n <= this.buffered || (final && start < this.buffered)) {
      this.fft.magnitudes(this.buffer, start, this.scratch);
      const centre = this.position + start + n / 2;
      const column = Math.min(this.columns - 1, Math.floor(centre / this.framesPerColumn));
      const base = column * this.bins;
      for (let b = 0; b < this.bins; b++) {
        if (this.scratch[b]! > this.data[base + b]!) this.data[base + b] = this.scratch[b]!;
      }
      start += this.hop;
    }
    if (start > 0) {
      this.buffer.copyWithin(0, start, this.buffered);
      this.buffered -= start;
      this.position += start;
    }
  }

  finish(): void {
    this.buffer.fill(0, this.buffered);
    this.drain(true);
  }
}
