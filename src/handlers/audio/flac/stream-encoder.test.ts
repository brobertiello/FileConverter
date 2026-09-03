import { describe, expect, it } from 'vitest';
import { FlacStreamEncoder, crc16, crc8 } from './stream-encoder';

/* ---------- a reference decoder, just enough to prove the encoder's output is lossless ---------- */

class BitReader {
  private pos = 0;
  constructor(private readonly bytes: Uint8Array) {}
  readBits(n: number): number {
    let value = 0;
    for (let i = 0; i < n; i++) {
      const byte = this.bytes[this.pos >> 3]!;
      const bit = (byte >> (7 - (this.pos & 7))) & 1;
      value = value * 2 + bit;
      this.pos++;
    }
    return value;
  }
  readSigned(n: number): number {
    const v = this.readBits(n);
    return v >= 2 ** (n - 1) ? v - 2 ** n : v;
  }
  readUnary(): number {
    let q = 0;
    while (this.readBits(1) === 0) q++;
    return q;
  }
  align(): void {
    this.pos = (this.pos + 7) & ~7;
  }
  get bytePosition(): number {
    return this.pos >> 3;
  }
}

function readUtf8Number(r: BitReader): number {
  const first = r.readBits(8);
  if (first < 0x80) return first;
  let extra = 0;
  let mask = 0x40;
  while (first & mask) {
    extra++;
    mask >>= 1;
  }
  let value = first & (mask - 1);
  for (let i = 0; i < extra; i++) value = value * 64 + (r.readBits(8) & 0x3f);
  return value;
}

function decodeSubframe(r: BitReader, n: number, bps: number): Int32Array {
  expect(r.readBits(1)).toBe(0);
  const type = r.readBits(6);
  expect(r.readBits(1)).toBe(0); // no wasted bits
  const out = new Int32Array(n);
  if (type === 0) {
    out.fill(r.readSigned(bps));
    return out;
  }
  if (type === 1) {
    for (let i = 0; i < n; i++) out[i] = r.readSigned(bps);
    return out;
  }
  expect(type & 0b111000).toBe(0b001000);
  const order = type & 7;
  for (let i = 0; i < order; i++) out[i] = r.readSigned(bps);
  expect(r.readBits(2)).toBe(0);
  const partitionOrder = r.readBits(4);
  const partitions = 1 << partitionOrder;
  const perPartition = n >> partitionOrder;
  let index = order;
  for (let p = 0; p < partitions; p++) {
    const k = r.readBits(4);
    expect(k).toBeLessThan(15);
    const count = p === 0 ? perPartition - order : perPartition;
    for (let i = 0; i < count; i++) {
      const q = r.readUnary();
      const low = k > 0 ? r.readBits(k) : 0;
      const u = q * 2 ** k + low;
      const residual = u & 1 ? -(u + 1) / 2 : u / 2;
      let prediction = 0;
      switch (order) {
        case 1:
          prediction = out[index - 1]!;
          break;
        case 2:
          prediction = 2 * out[index - 1]! - out[index - 2]!;
          break;
        case 3:
          prediction = 3 * out[index - 1]! - 3 * out[index - 2]! + out[index - 3]!;
          break;
        case 4:
          prediction =
            4 * out[index - 1]! - 6 * out[index - 2]! + 4 * out[index - 3]! - out[index - 4]!;
          break;
      }
      out[index++] = prediction + residual;
    }
  }
  expect(index).toBe(n);
  return out;
}

/** Decodes one frame into per-channel samples, checking sync, CRC-8 and CRC-16 on the way. */
function decodeFrame(
  bytes: Uint8Array,
  channels: number
): { frameNumber: number; channels: Int32Array[] } {
  const r = new BitReader(bytes);
  expect(r.readBits(14)).toBe(0x3ffe);
  expect(r.readBits(1)).toBe(0);
  expect(r.readBits(1)).toBe(0);
  const sizeCode = r.readBits(4);
  expect(r.readBits(4)).toBe(0);
  const assignment = r.readBits(4);
  expect(r.readBits(3)).toBe(0b100);
  expect(r.readBits(1)).toBe(0);
  const frameNumber = readUtf8Number(r);
  let n: number;
  if (sizeCode === 1) n = 192;
  else if (sizeCode >= 2 && sizeCode <= 5) n = 576 << (sizeCode - 2);
  else if (sizeCode === 6) n = r.readBits(8) + 1;
  else if (sizeCode === 7) n = r.readBits(16) + 1;
  else n = 256 << (sizeCode - 8);
  const headerEnd = r.bytePosition;
  expect(r.readBits(8)).toBe(crc8(bytes, 0, headerEnd));

  const decoded: Int32Array[] = [];
  if (channels === 2 && assignment >= 8) {
    const first = decodeSubframe(r, n, assignment === 9 ? 17 : 16);
    const second = decodeSubframe(r, n, assignment === 9 ? 16 : 17);
    const left = new Int32Array(n);
    const right = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      if (assignment === 8) {
        left[i] = first[i]!;
        right[i] = first[i]! - second[i]!;
      } else if (assignment === 9) {
        right[i] = second[i]!;
        left[i] = second[i]! + first[i]!;
      } else {
        let mid = first[i]!;
        const side = second[i]!;
        mid = mid * 2 + (side & 1);
        left[i] = (mid + side) >> 1;
        right[i] = (mid - side) >> 1;
      }
    }
    decoded.push(left, right);
  } else {
    expect(assignment).toBe(channels - 1);
    for (let c = 0; c < channels; c++) decoded.push(decodeSubframe(r, n, 16));
  }
  r.align();
  const footer = r.bytePosition;
  expect(r.readBits(16)).toBe(crc16(bytes, 0, footer));
  expect(r.bytePosition).toBe(bytes.length);
  return { frameNumber, channels: decoded };
}

function encodeAll(encoder: FlacStreamEncoder, pcm: Int16Array, chunk = 1000) {
  const frames = [];
  for (let i = 0; i < pcm.length; i += chunk)
    frames.push(...encoder.push(pcm.subarray(i, i + chunk)));
  frames.push(...encoder.flush());
  return frames;
}

function roundTrip(sampleRate: number, channels: number, pcm: Int16Array, blockSize?: number) {
  const encoder = new FlacStreamEncoder(sampleRate, channels, blockSize);
  const frames = encodeAll(encoder, pcm);
  const out = new Int16Array(pcm.length);
  let position = 0;
  frames.forEach((frame, index) => {
    const { frameNumber, channels: samples } = decodeFrame(frame.data, channels);
    expect(frameNumber).toBe(index);
    expect(samples[0]!.length).toBe(frame.samples);
    for (let i = 0; i < frame.samples; i++) {
      for (let c = 0; c < channels; c++) out[(position + i) * channels + c] = samples[c]![i]!;
    }
    position += frame.samples;
  });
  expect(position).toBe(pcm.length / channels);
  return { frames, out, bytes: frames.reduce((n, f) => n + f.data.length, 0) };
}

let seed = 12345;
const random = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

function stereoMusic(frames: number, sampleRate: number): Int16Array {
  const pcm = new Int16Array(frames * 2);
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate;
    const left =
      Math.sin(2 * Math.PI * 440 * t) * 12000 +
      Math.sin(2 * Math.PI * 660 * t) * 4000 +
      (random() - 0.5) * 600;
    const right = left * 0.8 + Math.sin(2 * Math.PI * 220 * t) * 3000 + (random() - 0.5) * 600;
    pcm[i * 2] = Math.max(-32768, Math.min(32767, Math.round(left)));
    pcm[i * 2 + 1] = Math.max(-32768, Math.min(32767, Math.round(right)));
  }
  return pcm;
}

describe('FlacStreamEncoder', () => {
  it('writes a 42-byte description with the stream parameters', () => {
    const description = new FlacStreamEncoder(44100, 2).description();
    expect(description.length).toBe(42);
    expect(String.fromCharCode(...description.subarray(0, 4))).toBe('fLaC');
    expect(description[4]).toBe(0x80);
    expect(Array.from(description.subarray(5, 8))).toEqual([0, 0, 34]);
    // sample rate 44100 = 0xAC44 in 20 bits, then channels-1 (1) in 3 bits, bps-1 (15) in 5 bits
    expect(Array.from(description.subarray(18, 22))).toEqual([0x0a, 0xc4, 0x42, 0xf0]);
  });

  it('round-trips stereo audio losslessly across several blocks and a short final block', () => {
    const pcm = stereoMusic(10_000, 44100);
    const { frames, out, bytes } = roundTrip(44100, 2, pcm);
    expect(frames.length).toBe(3); // 4096 + 4096 + 1808
    expect(frames[2]!.samples).toBe(1808);
    expect(Array.from(out)).toEqual(Array.from(pcm));
    expect(bytes).toBeLessThan(pcm.length * 2 * 0.75); // predictable tones compress well
  });

  it('round-trips mono, multichannel, and pathological inputs', () => {
    const mono = new Int16Array(5000).map((_, i) => Math.round(Math.sin(i / 7) * 20000));
    expect(Array.from(roundTrip(48000, 1, mono).out)).toEqual(Array.from(mono));

    const six = new Int16Array(6 * 3000).map(
      (_, i) => Math.round(Math.sin(i / 11) * 10000) + (i % 6) * 100
    );
    expect(Array.from(roundTrip(48000, 6, six).out)).toEqual(Array.from(six));

    const noise = new Int16Array(2 * 4096).map(() => Math.round((random() - 0.5) * 65535));
    const noisy = roundTrip(44100, 2, noise);
    expect(Array.from(noisy.out)).toEqual(Array.from(noise));

    const extremes = new Int16Array(2 * 1000).map((_, i) =>
      i % 3 === 0 ? 32767 : i % 3 === 1 ? -32768 : 0
    );
    expect(Array.from(roundTrip(8000, 2, extremes).out)).toEqual(Array.from(extremes));
  });

  it('collapses digital silence into constant subframes', () => {
    const silence = new Int16Array(2 * 4096 * 2);
    const { frames, out } = roundTrip(44100, 2, silence);
    expect(Array.from(out)).toEqual(Array.from(silence));
    expect(frames[0]!.data.length).toBeLessThan(32);
  });

  it('handles odd block sizes through the 8-bit and 16-bit size codes', () => {
    const pcm = stereoMusic(1000, 44100);
    expect(Array.from(roundTrip(44100, 2, pcm, 200).out)).toEqual(Array.from(pcm));
    expect(Array.from(roundTrip(44100, 2, pcm, 600).out)).toEqual(Array.from(pcm));
  });
});
