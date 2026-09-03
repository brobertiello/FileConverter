import { describe, expect, it } from 'vitest';
import { aiffToWav, readExtended, wavToAiff, writeExtended } from './aiff';

function wavFile(
  channels: number,
  sampleRate: number,
  bits: number,
  samples: number[]
): Uint8Array {
  const bytesPerSample = bits / 8;
  const data = new Uint8Array(samples.length * bytesPerSample);
  const view = new DataView(data.buffer);
  samples.forEach((s, i) => {
    if (bits === 8) data[i] = s + 128;
    else if (bits === 16) view.setInt16(i * 2, s, true);
    else if (bits === 24) {
      data[i * 3] = s & 0xff;
      data[i * 3 + 1] = (s >> 8) & 0xff;
      data[i * 3 + 2] = (s >> 16) & 0xff;
    } else view.setInt32(i * 4, s, true);
  });
  const wav = new Uint8Array(44 + data.length);
  const w = new DataView(wav.buffer);
  wav.set(
    Uint8Array.from('RIFF', (c) => c.charCodeAt(0)),
    0
  );
  w.setUint32(4, 36 + data.length, true);
  wav.set(
    Uint8Array.from('WAVEfmt ', (c) => c.charCodeAt(0)),
    8
  );
  w.setUint32(16, 16, true);
  w.setUint16(20, 1, true);
  w.setUint16(22, channels, true);
  w.setUint32(24, sampleRate, true);
  w.setUint32(28, sampleRate * channels * bytesPerSample, true);
  w.setUint16(32, channels * bytesPerSample, true);
  w.setUint16(34, bits, true);
  wav.set(
    Uint8Array.from('data', (c) => c.charCodeAt(0)),
    36
  );
  w.setUint32(40, data.length, true);
  wav.set(data, 44);
  return wav;
}

describe('80-bit extended floats', () => {
  it('round-trips common sample rates', () => {
    for (const rate of [8000, 22050, 44100, 48000, 96000, 192000]) {
      expect(readExtended(writeExtended(rate), 0)).toBeCloseTo(rate, 6);
    }
    // 44100 Hz is the canonical example: 0x400E AC44 0000 0000 0000 (10 bytes)
    expect(
      Array.from(writeExtended(44100))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    ).toBe('400eac44000000000000');
  });
});

describe('WAV ↔ AIFF', () => {
  it('round-trips 16-bit stereo samples with byte swapping', () => {
    const samples = [0, 1, -1, 32767, -32768, 1234, -1234, 100];
    const wav = wavFile(2, 44100, 16, samples);
    const { aiff, info } = wavToAiff(wav);
    expect(info).toEqual({ channels: 2, sampleRate: 44100, bitsPerSample: 16, frames: 4 });
    expect(String.fromCharCode(...aiff.subarray(0, 4))).toBe('FORM');
    expect(String.fromCharCode(...aiff.subarray(8, 12))).toBe('AIFF');
    // First sample (0) then 1: big-endian 0x0001 sits at the start of the sound data.
    expect(Array.from(aiff.subarray(54, 58))).toEqual([0, 0, 0, 1]);

    const back = aiffToWav(aiff);
    expect(back.info).toEqual(info);
    expect(Array.from(back.wav)).toEqual(Array.from(wav));
  });

  it('handles 8-bit signed/unsigned and 24-bit samples', () => {
    const eight = wavFile(1, 8000, 8, [0, 127, -128, 5]);
    expect(Array.from(aiffToWav(wavToAiff(eight).aiff).wav)).toEqual(Array.from(eight));
    const twentyFour = wavFile(1, 48000, 24, [0, 8388607, -8388608, 65536]);
    expect(Array.from(aiffToWav(wavToAiff(twentyFour).aiff).wav)).toEqual(Array.from(twentyFour));
  });

  it('rejects non-AIFF and non-PCM input with specific errors', () => {
    expect(() => aiffToWav(new Uint8Array([1, 2, 3]))).toThrowError(/not an AIFF/);
    const float = wavFile(1, 8000, 16, [1, 2]);
    new DataView(float.buffer).setUint16(20, 3, true); // WAVE_FORMAT_IEEE_FLOAT
    expect(() => wavToAiff(float)).toThrowError(/integer PCM/);
  });
});
