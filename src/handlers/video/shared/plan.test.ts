import { describe, expect, it } from 'vitest';
import { ConversionError } from '../../../core/errors';
import type { LegalGate } from '../../../core/types';
import type { MediaInfo, VideoTrackInfo } from './inspect';
import {
  codecLabel,
  planConversion,
  qualityLevel,
  targetFrameSize,
  type ContainerSupport,
  type EncodableCodecs,
} from './plan';

const MP4: ContainerSupport = {
  video: new Set(['avc', 'hevc', 'av1', 'vp9']),
  audio: new Set(['aac', 'opus', 'mp3']),
  rotationMetadata: true,
};
const WEBM: ContainerSupport = {
  video: new Set(['vp8', 'vp9', 'av1']),
  audio: new Set(['opus', 'vorbis']),
  rotationMetadata: false,
};
const ALL: EncodableCodecs = {
  video: new Set(['avc', 'hevc', 'vp9', 'vp8', 'av1']),
  audio: new Set(['aac', 'opus']),
};
const NONE: EncodableCodecs = { video: new Set(), audio: new Set() };
const OPEN: Record<LegalGate, boolean> = {
  'hevc-encode': true,
  'aac-encode': true,
  'heic-encode': false,
};

const h264 = (overrides: Partial<VideoTrackInfo> = {}): VideoTrackInfo => ({
  codec: 'avc',
  width: 1920,
  height: 1080,
  rotation: 0,
  canDecode: true,
  ...overrides,
});
const info = (
  video: VideoTrackInfo | null,
  audioCodecs: Array<'aac' | 'opus' | 'vorbis' | 'ac3'> = ['aac']
): MediaInfo => ({
  duration: 10,
  video,
  audio: audioCodecs.map((codec) => ({
    codec,
    channels: 2,
    sampleRate: 48000,
    canDecode: codec !== 'ac3',
  })),
});

describe('planConversion', () => {
  it('remuxes when the container can hold every track and nothing was asked to change', () => {
    const plan = planConversion(info(h264({ rotation: 90 })), 'video/mp4', {}, MP4, ALL, OPEN);
    expect(plan.mode).toBe('remux');
    expect(plan.video).toEqual({ copy: true, codec: 'avc' });
    expect(plan.audio).toEqual([{ copy: true, codec: 'aac' }]);
    expect(plan.warnings).toEqual([]);
  });

  it('transcodes video (and copies audio) when a quality or size is requested', () => {
    const plan = planConversion(
      info(h264()),
      'video/mp4',
      { quality: 0.5, resize: { maxWidth: 1280 } },
      MP4,
      ALL,
      OPEN
    );
    expect(plan.mode).toBe('transcode');
    expect(plan.video).toEqual({
      copy: false,
      codec: 'avc',
      width: 1280,
      height: 720,
      quality: 'medium',
    });
    expect(plan.audio).toEqual([{ copy: true, codec: 'aac' }]);
  });

  it('re-encodes H.264 to VP9 for WebM and Opus for audio, and says so', () => {
    const plan = planConversion(info(h264()), 'video/webm', {}, WEBM, ALL, OPEN);
    expect(plan.mode).toBe('transcode');
    expect(plan.video?.codec).toBe('vp9');
    expect(plan.audio).toEqual([{ copy: false, codec: 'opus' }]);
    expect(plan.warnings.join(' ')).toContain(
      'WebM cannot hold H.264 video, so it was re-encoded as VP9'
    );
    expect(plan.warnings.join(' ')).toContain('re-encoded from AAC to Opus');
  });

  it('bakes rotation into frames for containers without a rotation flag', () => {
    const plan = planConversion(
      info(h264({ codec: 'vp9', rotation: 90 }), ['opus']),
      'video/webm',
      {},
      WEBM,
      ALL,
      OPEN
    );
    expect(plan.mode).toBe('transcode');
    expect(plan.video?.copy).toBe(false);
    expect(plan.warnings.join(' ')).toContain('rotation was baked into the frames');
  });

  it('honours an explicit codec and an explicit bitrate', () => {
    const plan = planConversion(
      info(h264()),
      'video/mp4',
      { videoCodec: 'av1', videoBitrateKbps: 2500 },
      MP4,
      ALL,
      OPEN
    );
    expect(plan.video).toEqual({ copy: false, codec: 'av1', bitrate: 2_500_000 });
  });

  it('refuses H.265 when the legal gate is closed', () => {
    expect(() =>
      planConversion(info(h264()), 'video/mp4', { videoCodec: 'hevc' }, MP4, ALL, {
        ...OPEN,
        'hevc-encode': false,
      })
    ).toThrowError(ConversionError);
    try {
      planConversion(info(h264()), 'video/mp4', { videoCodec: 'hevc' }, MP4, ALL, {
        ...OPEN,
        'hevc-encode': false,
      });
    } catch (error) {
      expect((error as ConversionError).code).toBe('legal-gate-closed');
    }
  });

  it('falls back from AAC to Opus for MP4 audio when the AAC gate is closed', () => {
    const plan = planConversion(info(h264(), ['vorbis']), 'video/mp4', {}, MP4, ALL, {
      ...OPEN,
      'aac-encode': false,
    });
    expect(plan.audio).toEqual([{ copy: false, codec: 'opus' }]);
  });

  it('drops audio it can neither store nor decode, with a warning', () => {
    const plan = planConversion(
      info(h264(), ['ac3']),
      'video/webm',
      { quality: 0.9 },
      WEBM,
      ALL,
      OPEN
    );
    expect(plan.audio[0]).toMatchObject({ discard: true });
    expect(plan.warnings.join(' ')).toContain('cannot decode it for re-encoding');
    expect(plan.mode).toBe('transcode');
  });

  it('still counts as a remux when only a discarded track differs', () => {
    const plan = planConversion(info(h264(), ['aac', 'ac3']), 'video/mp4', {}, MP4, ALL, OPEN);
    expect(plan.mode).toBe('remux');
    expect(plan.audio[1]).toMatchObject({ discard: true });
  });

  it('fails clearly when the browser cannot decode the source video and a re-encode is needed', () => {
    expect(() =>
      planConversion(
        info(h264({ codec: 'hevc', canDecode: false })),
        'video/webm',
        {},
        WEBM,
        ALL,
        OPEN
      )
    ).toThrowError(/cannot decode H\.265 video/);
  });

  it('fails clearly when no encoder exists for the target container', () => {
    expect(() => planConversion(info(h264()), 'video/webm', {}, WEBM, NONE, OPEN)).toThrowError(
      /no video encoder that WebM can hold/
    );
  });

  it('fails clearly for files without any tracks', () => {
    expect(() =>
      planConversion({ duration: 0, video: null, audio: [] }, 'video/mp4', {}, MP4, ALL, OPEN)
    ).toThrowError(/No audio or video tracks/);
  });
});

describe('targetFrameSize', () => {
  it('returns null without a resize request or when nothing changes', () => {
    expect(targetFrameSize(h264(), undefined)).toBeNull();
    expect(targetFrameSize(h264(), { maxWidth: 4000 })).toBeNull();
  });

  it('keeps dimensions even for encoders', () => {
    expect(targetFrameSize(h264({ width: 1001, height: 601 }), { scale: 0.5 })).toEqual({
      width: 500,
      height: 300,
    });
  });

  it('plans in display space for rotated video', () => {
    // 1920×1080 stored, shown as 1080×1920 portrait. "Max width 540" applies to the portrait width,
    // and the plan carries the portrait size because mediabunny rotates before resizing.
    expect(targetFrameSize(h264({ rotation: 90 }), { maxWidth: 540 })).toEqual({
      width: 540,
      height: 960,
    });
  });
});

describe('helpers', () => {
  it('maps quality to presets', () => {
    expect(qualityLevel(undefined)).toBe('high');
    expect(qualityLevel(0.1)).toBe('very-low');
    expect(qualityLevel(0.5)).toBe('medium');
    expect(qualityLevel(1)).toBe('very-high');
  });

  it('labels codecs for humans', () => {
    expect(codecLabel('avc')).toBe('H.264');
    expect(codecLabel('pcm-s16')).toBe('PCM');
    expect(codecLabel(null)).toBe('an unknown codec');
  });
});
