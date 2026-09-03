import { ConversionError } from '../../../core/errors';

/**
 * AIFF ↔ WAV, both uncompressed PCM. mediabunny reads and writes WAV but not AIFF, so AIFF
 * input becomes a WAV in memory before demuxing, and AIFF output is a WAV result rewritten
 * with big-endian samples and an AIFF header. Both directions are pure and unit-tested.
 */

export interface PcmInfo {
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  frames: number;
}

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const fourcc = (b: Uint8Array, o: number) =>
  String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);

/** 80-bit IEEE 754 extended precision, as AIFF stores the sample rate. */
export function writeExtended(value: number): Uint8Array {
  const out = new Uint8Array(10);
  if (value === 0) return out;
  const sign = value < 0 ? 0x8000 : 0;
  const v = Math.abs(value);
  let exponent = Math.floor(Math.log2(v));
  let mantissa = v / 2 ** exponent; // in [1, 2)
  if (mantissa >= 2) {
    mantissa /= 2;
    exponent += 1;
  }
  const biased = exponent + 16383;
  const hi = Math.floor(mantissa * 2 ** 31); // top 32 bits of the 64-bit mantissa, leading 1 included
  const lo = Math.floor((mantissa * 2 ** 31 - hi) * 2 ** 32);
  const view = new DataView(out.buffer);
  view.setUint16(0, sign | biased);
  view.setUint32(2, hi >>> 0);
  view.setUint32(6, lo >>> 0);
  return out;
}

export function readExtended(bytes: Uint8Array, offset: number): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 10);
  const se = view.getUint16(0);
  const exponent = (se & 0x7fff) - 16383;
  const hi = view.getUint32(2);
  const lo = view.getUint32(6);
  const mantissa = hi / 2 ** 31 + lo / 2 ** 63;
  const value = mantissa * 2 ** exponent;
  return se & 0x8000 ? -value : value;
}

/** Converts an AIFF (or AIFF-C with `NONE` compression) file into an equivalent little-endian WAV. */
export function aiffToWav(aiff: Uint8Array): { wav: Uint8Array<ArrayBuffer>; info: PcmInfo } {
  if (aiff.length < 12 || fourcc(aiff, 0) !== 'FORM' || !/^AIF[FC]$/.test(fourcc(aiff, 8))) {
    throw new ConversionError('decode-failed', 'This is not an AIFF file.');
  }
  const view = new DataView(aiff.buffer, aiff.byteOffset, aiff.byteLength);
  let channels = 0;
  let frames = 0;
  let bits = 0;
  let sampleRate = 0;
  let pcm: Uint8Array | null = null;
  let compressed = false;
  const isAifc = fourcc(aiff, 8) === 'AIFC';
  let p = 12;
  while (p + 8 <= aiff.length) {
    const id = fourcc(aiff, p);
    const size = view.getUint32(p + 4);
    const body = p + 8;
    if (id === 'COMM' && size >= 18) {
      channels = view.getUint16(body);
      frames = view.getUint32(body + 2);
      bits = view.getUint16(body + 6);
      sampleRate = Math.round(readExtended(aiff, body + 8));
      if (isAifc && size >= 22) {
        const compression = fourcc(aiff, body + 18);
        compressed = compression !== 'NONE' && compression !== 'sowt' && compression !== 'twos';
        if (compression === 'sowt') {
          // little-endian AIFF-C: handled below by not swapping
          compressed = false;
          bits = -bits; // marker for little-endian, resolved below
        }
      }
    } else if (id === 'SSND' && size >= 8) {
      const offset = view.getUint32(body);
      pcm = aiff.subarray(body + 8 + offset, body + size);
    }
    p = body + size + (size & 1);
  }
  if (compressed)
    throw new ConversionError('unsupported-here', 'Compressed AIFF-C files are not supported.');
  const littleEndian = bits < 0;
  if (littleEndian) bits = -bits;
  if (!pcm || channels < 1 || bits % 8 !== 0 || bits < 8 || bits > 32 || sampleRate <= 0) {
    throw new ConversionError(
      'decode-failed',
      'This AIFF file is missing its sound data or has an unusual layout.'
    );
  }
  const bytesPerSample = bits / 8;
  const blockAlign = channels * bytesPerSample;
  const dataLength =
    Math.min(pcm.length, frames * blockAlign) -
    (Math.min(pcm.length, frames * blockAlign) % blockAlign);
  const data = new Uint8Array(dataLength);
  if (littleEndian || bytesPerSample === 1) {
    data.set(pcm.subarray(0, dataLength));
  } else {
    for (let i = 0; i < dataLength; i += bytesPerSample) {
      for (let k = 0; k < bytesPerSample; k++) data[i + k] = pcm[i + bytesPerSample - 1 - k]!;
    }
  }
  if (bytesPerSample === 1) {
    // AIFF 8-bit is signed, WAV 8-bit is unsigned.
    for (let i = 0; i < data.length; i++) data[i] = (data[i]! + 128) & 0xff;
  }

  const wav = new Uint8Array(44 + data.length);
  const w = new DataView(wav.buffer);
  wav.set(ascii('RIFF'), 0);
  w.setUint32(4, 36 + data.length, true);
  wav.set(ascii('WAVE'), 8);
  wav.set(ascii('fmt '), 12);
  w.setUint32(16, 16, true);
  w.setUint16(20, 1, true);
  w.setUint16(22, channels, true);
  w.setUint32(24, sampleRate, true);
  w.setUint32(28, sampleRate * blockAlign, true);
  w.setUint16(32, blockAlign, true);
  w.setUint16(34, bits, true);
  wav.set(ascii('data'), 36);
  w.setUint32(40, data.length, true);
  wav.set(data, 44);
  return {
    wav,
    info: { channels, sampleRate, bitsPerSample: bits, frames: data.length / blockAlign },
  };
}

/** Converts an integer-PCM WAV file into an AIFF file (big-endian samples). */
export function wavToAiff(wav: Uint8Array): { aiff: Uint8Array<ArrayBuffer>; info: PcmInfo } {
  if (wav.length < 12 || fourcc(wav, 0) !== 'RIFF' || fourcc(wav, 8) !== 'WAVE') {
    throw new ConversionError('decode-failed', 'This is not a WAV file.');
  }
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let format = 0;
  let channels = 0;
  let sampleRate = 0;
  let bits = 0;
  let pcm: Uint8Array | null = null;
  let p = 12;
  while (p + 8 <= wav.length) {
    const id = fourcc(wav, p);
    const size = view.getUint32(p + 4, true);
    const body = p + 8;
    if (id === 'fmt ' && size >= 16) {
      format = view.getUint16(body, true);
      channels = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
      bits = view.getUint16(body + 14, true);
      if (format === 0xfffe && size >= 40) format = view.getUint16(body + 24, true); // WAVE_FORMAT_EXTENSIBLE sub-format
    } else if (id === 'data') {
      pcm = wav.subarray(body, Math.min(wav.length, body + size));
    }
    p = body + size + (size & 1);
  }
  if (format !== 1 || !pcm || channels < 1 || bits % 8 !== 0 || bits < 8 || bits > 32) {
    throw new ConversionError(
      'unsupported-here',
      'Only integer PCM WAV data can be written as AIFF.'
    );
  }
  const bytesPerSample = bits / 8;
  const blockAlign = channels * bytesPerSample;
  const dataLength = pcm.length - (pcm.length % blockAlign);
  const frames = dataLength / blockAlign;
  const data = new Uint8Array(dataLength);
  if (bytesPerSample === 1) {
    for (let i = 0; i < dataLength; i++) data[i] = (pcm[i]! - 128) & 0xff;
  } else {
    for (let i = 0; i < dataLength; i += bytesPerSample) {
      for (let k = 0; k < bytesPerSample; k++) data[i + k] = pcm[i + bytesPerSample - 1 - k]!;
    }
  }

  const ssndSize = 8 + data.length;
  const aiff = new Uint8Array(12 + 26 + 16 + data.length + (data.length & 1));
  const a = new DataView(aiff.buffer);
  aiff.set(ascii('FORM'), 0);
  a.setUint32(4, aiff.length - 8);
  aiff.set(ascii('AIFF'), 8);
  aiff.set(ascii('COMM'), 12);
  a.setUint32(16, 18);
  a.setUint16(20, channels);
  a.setUint32(22, frames);
  a.setUint16(26, bits);
  aiff.set(writeExtended(sampleRate), 28);
  aiff.set(ascii('SSND'), 38);
  a.setUint32(42, ssndSize);
  a.setUint32(46, 0); // offset
  a.setUint32(50, 0); // block size
  aiff.set(data, 54);
  return { aiff, info: { channels, sampleRate, bitsPerSample: bits, frames } };
}
