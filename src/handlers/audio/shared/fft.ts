/**
 * A small radix-2 FFT for spectrograms: real input, magnitude output, Hann window. Written here
 * rather than pulled in as a dependency because the whole thing is fifty lines and the
 * spectrogram is the only caller.
 */
export class RealFft {
  readonly size: number;
  private readonly cos: Float32Array;
  private readonly sin: Float32Array;
  private readonly reverse: Uint32Array;
  private readonly window: Float32Array;
  private readonly re: Float32Array;
  private readonly im: Float32Array;

  constructor(size: number) {
    if (size < 2 || (size & (size - 1)) !== 0) throw new Error('FFT size must be a power of two');
    this.size = size;
    this.cos = new Float32Array(size / 2);
    this.sin = new Float32Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((-2 * Math.PI * i) / size);
      this.sin[i] = Math.sin((-2 * Math.PI * i) / size);
    }
    this.reverse = new Uint32Array(size);
    const bits = Math.log2(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.reverse[i] = r;
    }
    this.window = new Float32Array(size);
    for (let i = 0; i < size; i++)
      this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
    this.re = new Float32Array(size);
    this.im = new Float32Array(size);
  }

  /** Number of magnitude bins written by `magnitudes`: size / 2 (DC up to Nyquist, exclusive). */
  get bins(): number {
    return this.size / 2;
  }

  /**
   * Windows `input` (starting at `offset`), transforms it, and writes the magnitude of each bin
   * into `out`, scaled so a full-scale sine reads about 1.
   */
  magnitudes(input: Float32Array, offset: number, out: Float32Array): void {
    const n = this.size;
    const { re, im, reverse, window, cos, sin } = this;
    for (let i = 0; i < n; i++) {
      const sample = input[offset + i] ?? 0;
      re[reverse[i]!] = sample * window[i]!;
      im[reverse[i]!] = 0;
    }
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      const step = n / len;
      for (let start = 0; start < n; start += len) {
        for (let k = 0; k < half; k++) {
          const wr = cos[k * step]!;
          const wi = sin[k * step]!;
          const a = start + k;
          const b = a + half;
          const tr = re[b]! * wr - im[b]! * wi;
          const ti = re[b]! * wi + im[b]! * wr;
          re[b] = re[a]! - tr;
          im[b] = im[a]! - ti;
          re[a] = re[a]! + tr;
          im[a] = im[a]! + ti;
        }
      }
    }
    // Hann halves the amplitude on average; 2/n turns a full-scale sine into ~1.
    const scale = 4 / n;
    for (let i = 0; i < n / 2; i++) out[i] = Math.hypot(re[i]!, im[i]!) * scale;
  }
}
