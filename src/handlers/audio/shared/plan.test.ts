import type { AudioCodec } from 'mediabunny';
import { describe, expect, it } from 'vitest';
import type { ConversionError } from '../../../core/errors';
import type { LegalGate } from '../../../core/types';
import type { AudioTrackInfo } from '../../video/shared/inspect';
import { defaultBitrateKbps, planAudioConversion, targetCodec } from './plan';

const track = (overrides: Partial<AudioTrackInfo> = {}): AudioTrackInfo => ({
  codec: 'pcm-s16',
  channels: 2,
  sampleRate: 44100,
  canDecode: true,
  ...overrides,
});
const ALL = new Set<AudioCodec>(['mp3', 'aac', 'opus', 'flac']);
const OPEN: Record<LegalGate, boolean> = {
  'hevc-encode': true,
  'aac-encode': true,
  'heic-encode': false,
};
const MP4 = new Set<AudioCodec>(['aac', 'opus', 'mp3', 'flac']);
const MP3 = new Set<AudioCodec>(['mp3']);
const WAV = new Set<AudioCodec>(['pcm-s16', 'pcm-s24', 'pcm-f32']);
const OGG = new Set<AudioCodec>(['opus', 'vorbis']);

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return (error as ConversionError).code;
  }
  return null;
};

describe('planAudioConversion', () => {
  it('copies AAC into M4A untouched (video → audio extraction is a remux)', () => {
    const plan = planAudioConversion(track({ codec: 'aac' }), 'audio/mp4', {}, MP4, ALL, OPEN);
    expect(plan).toEqual({ copy: true, codec: 'aac', warnings: [] });
  });

  it('encodes PCM to MP3 at the default 192 kbps', () => {
    const plan = planAudioConversion(track(), 'audio/mpeg', {}, MP3, ALL, OPEN);
    expect(plan).toEqual({ copy: false, codec: 'mp3', bitrate: 192_000, warnings: [] });
  });

  it('maps quality to bitrate bands and lets an explicit bitrate win', () => {
    expect(defaultBitrateKbps('mp3', 0.1)).toBe(128);
    expect(defaultBitrateKbps('opus', 0.95)).toBe(192);
    const plan = planAudioConversion(
      track(),
      'audio/opus',
      { quality: 0.5, bitrateKbps: 80 },
      OGG,
      ALL,
      OPEN
    );
    expect(plan.bitrate).toBe(80_000);
  });

  it('warns about lossy-to-lossy generation loss', () => {
    const plan = planAudioConversion(track({ codec: 'aac' }), 'audio/mpeg', {}, MP3, ALL, OPEN);
    expect(plan.copy).toBe(false);
    expect(plan.warnings.join(' ')).toContain('Lossy-to-lossy');
  });

  it('fixes sample rates and channel counts MP3 cannot carry', () => {
    const plan = planAudioConversion(
      track({ sampleRate: 96000, channels: 6 }),
      'audio/mpeg',
      {},
      MP3,
      ALL,
      OPEN
    );
    expect(plan.sampleRate).toBe(48000);
    expect(plan.numberOfChannels).toBe(2);
    expect(plan.warnings.join(' ')).toContain('resampled to 48000 Hz');
    expect(plan.warnings.join(' ')).toContain('mixed down to stereo');
  });

  it('re-encodes instead of copying when the user changes rate, channels, or bitrate', () => {
    expect(
      planAudioConversion(
        track({ codec: 'mp3' }),
        'audio/mpeg',
        { sampleRate: 22050 },
        MP3,
        ALL,
        OPEN
      )
    ).toMatchObject({ copy: false, sampleRate: 22050 });
    expect(
      planAudioConversion(track({ codec: 'mp3' }), 'audio/mpeg', { channels: 1 }, MP3, ALL, OPEN)
    ).toMatchObject({ copy: false, numberOfChannels: 1 });
    expect(
      planAudioConversion(
        track({ codec: 'mp3' }),
        'audio/mpeg',
        { bitrateKbps: 128 },
        MP3,
        ALL,
        OPEN
      )
    ).toMatchObject({ copy: false, bitrate: 128_000 });
    expect(
      planAudioConversion(track({ codec: 'mp3' }), 'audio/mpeg', {}, MP3, ALL, OPEN).copy
    ).toBe(true);
  });

  it('chooses the PCM format for WAV and AIFF', () => {
    expect(
      planAudioConversion(track({ codec: 'flac' }), 'audio/wav', {}, WAV, ALL, OPEN)
    ).toMatchObject({ copy: false, codec: 'pcm-s16' });
    expect(
      planAudioConversion(
        track({ codec: 'flac' }),
        'audio/wav',
        { pcmFormat: 'f32' },
        WAV,
        ALL,
        OPEN
      ).codec
    ).toBe('pcm-f32');
    const aiff = planAudioConversion(
      track({ codec: 'flac' }),
      'audio/aiff',
      { pcmFormat: 'f32' },
      WAV,
      ALL,
      OPEN
    );
    expect(aiff.codec).toBe('pcm-s24');
    expect(aiff.warnings.join(' ')).toContain('24-bit');
    expect(targetCodec('audio/flac', {}, [])).toBe('flac');
  });

  it('refuses gated, unencodable, and undecodable cases with specific codes', () => {
    expect(
      code(() =>
        planAudioConversion(track(), 'audio/mp4', {}, MP4, ALL, { ...OPEN, 'aac-encode': false })
      )
    ).toBe('legal-gate-closed');
    expect(code(() => planAudioConversion(track(), 'audio/opus', {}, OGG, new Set(), OPEN))).toBe(
      'unsupported-here'
    );
    expect(
      code(() =>
        planAudioConversion(
          track({ codec: 'vorbis', canDecode: false }),
          'audio/mpeg',
          {},
          MP3,
          ALL,
          OPEN
        )
      )
    ).toBe('unsupported-here');
    expect(code(() => planAudioConversion(null, 'audio/mpeg', {}, MP3, ALL, OPEN))).toBe(
      'decode-failed'
    );
  });

  it('only copies when the source codec is the one the target implies', () => {
    // FLAC in MP4 is technically allowed by the container, but the user asked for M4A, i.e. AAC.
    expect(
      planAudioConversion(track({ codec: 'flac' }), 'audio/mp4', {}, MP4, ALL, OPEN)
    ).toMatchObject({ copy: false, codec: 'aac' });
    // Opus could sit inside MP4, but M4A means AAC to every player out there.
    expect(
      planAudioConversion(track({ codec: 'opus' }), 'audio/mp4', {}, MP4, ALL, OPEN)
    ).toMatchObject({ copy: false, codec: 'aac' });
  });

  it('keeps PCM at its native bit depth unless a format is chosen', () => {
    expect(
      planAudioConversion(track({ codec: 'pcm-s24' }), 'audio/wav', {}, WAV, ALL, OPEN)
    ).toEqual({ copy: true, codec: 'pcm-s24', warnings: [] });
    expect(
      planAudioConversion(track({ codec: 'pcm-s24' }), 'audio/aiff', {}, WAV, ALL, OPEN)
    ).toEqual({ copy: true, codec: 'pcm-s24', warnings: [] });
    expect(
      planAudioConversion(track({ codec: 'pcm-f32' }), 'audio/aiff', {}, WAV, ALL, OPEN)
    ).toMatchObject({ copy: false, codec: 'pcm-s16' });
    expect(
      planAudioConversion(
        track({ codec: 'pcm-s24' }),
        'audio/wav',
        { pcmFormat: 's16' },
        WAV,
        ALL,
        OPEN
      )
    ).toMatchObject({ copy: false, codec: 'pcm-s16' });
  });
});
