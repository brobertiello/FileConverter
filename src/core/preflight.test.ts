import { describe, expect, it } from 'vitest';
import { LIMITS } from '../config/limits';
import type { Measurements } from './estimates';
import type { ImageFacts, MediaFacts } from './facts';
import { audioCopies, preflight, videoCopies, type PreflightInput } from './preflight';

const desktop = { memoryGb: 16, mobile: false, isolated: true };
const phone = { memoryGb: 2, mobile: true, isolated: false };

const photo = (width: number, height: number): ImageFacts => ({
  kind: 'image',
  alpha: 'absent',
  animated: false,
  exif: false,
  gps: false,
  icc: false,
  thumbnail: false,
  orientation: 1,
  dimensions: { width, height },
});

const clip = (over: Partial<MediaFacts> = {}): MediaFacts => ({
  kind: 'media',
  duration: 60,
  video: { codec: 'avc', width: 1920, height: 1080, rotation: 0, canDecode: true },
  audio: [{ codec: 'aac', channels: 2, sampleRate: 48000, canDecode: true }],
  otherTracks: 0,
  tags: [],
  artwork: 0,
  ...over,
});

const base = (over: Partial<PreflightInput>): PreflightInput => ({
  mime: 'video/quicktime',
  target: 'video/mp4',
  options: {},
  facts: clip(),
  bytes: 50e6,
  strategies: ['remux', 'native', 'ffmpeg'],
  device: desktop,
  ...over,
});

const ids = (input: PreflightInput) => preflight(input).items.map((item) => item.id);

const measured: Measurements = {
  videoFps: 240,
  videoCodec: 'H.264',
  videoHardware: true,
  videoFrame: { width: 640, height: 360 },
  webpMegapixelsPerSecond: 10,
};

describe('the engine a conversion comes down to', () => {
  it('copies MOV → MP4 streams and says so', () => {
    const plan = preflight(base({}));
    expect(plan.engine).toBe('remux');
    expect(plan.mode).toBe('copy');
    expect(plan.items).toEqual([]);
    expect(plan.summary).toContain('no re-encoding');
  });

  it('falls through to the browser codecs when the container cannot hold the codec, an option forces a re-encode, or a rotation has to be baked in', () => {
    const webm = preflight(base({ target: 'video/webm' }));
    expect(webm.engine).toBe('native');
    expect(webm.mode).toBe('reencode');
    expect(webm.summary).toContain('your browser’s own codecs');
    expect(preflight(base({ options: { quality: 0.5 } })).engine).toBe('native');
    const rotated = clip({
      video: { codec: 'avc', width: 1920, height: 1080, rotation: 90, canDecode: true },
    });
    expect(preflight(base({ facts: rotated })).engine).toBe('remux');
    expect(preflight(base({ target: 'video/x-matroska', facts: rotated })).engine).toBe('native');
  });

  it('calls a copied video with re-encoded audio a partial copy', () => {
    const plan = preflight(
      base({
        target: 'video/webm',
        facts: clip({
          video: { codec: 'vp9', width: 1280, height: 720, rotation: 0, canDecode: true },
        }),
      })
    );
    expect(plan.engine).toBe('native');
    expect(plan.summary).toBe('Video copied as it is; the audio is re-encoded to fit WebM.');
  });

  it('skips the browser codecs when they cannot decode the source, and blocks when nothing else can', () => {
    const hevc = clip({
      video: { codec: 'hevc', width: 1920, height: 1080, rotation: 0, canDecode: false },
    });
    const withFallback = preflight(base({ target: 'video/webm', facts: hevc }));
    expect(withFallback.engine).toBe('ffmpeg');
    expect(withFallback.blocked).toBe(false);
    expect(withFallback.items.map((item) => item.id)).toContain('fallback-decoder');
    const withoutFallback = preflight(
      base({ target: 'video/webm', facts: hevc, strategies: ['remux', 'native'] })
    );
    expect(withoutFallback.blocked).toBe(true);
    expect(withoutFallback.items[0]).toMatchObject({ id: 'cannot-decode', pill: 'No decoder' });
    expect(withoutFallback.items[0]!.text).toContain('H.265');
    // MP4 holds HEVC as it is, so the copy needs no decoder at all.
    expect(preflight(base({ facts: hevc })).engine).toBe('remux');
  });

  it('trusts the planner when nothing is known about the file', () => {
    expect(preflight(base({ facts: null })).engine).toBe('remux');
    expect(preflight(base({ facts: { kind: 'none' }, strategies: ['ffmpeg'] })).engine).toBe(
      'ffmpeg'
    );
    expect(preflight(base({ strategies: [] })).engine).toBeNull();
  });

  it('describes drawn conversions by what they draw', () => {
    expect(
      preflight(base({ target: 'image/gif', strategies: ['native', 'ffmpeg'] })).summary
    ).toContain('redrawn as a GIF');
    expect(
      preflight(
        base({ target: 'image/png', strategies: ['native'], options: { frameMode: 'sheet' } })
      ).summary
    ).toContain('contact sheet');
    expect(
      preflight(
        base({
          mime: 'image/jpeg',
          target: 'video/mp4',
          strategies: ['native'],
          facts: photo(100, 100),
          parts: 12,
        })
      ).summary
    ).toContain('laid out in order');
  });
});

describe('the limits mirror the handlers', () => {
  it('refuses and warns at the fallback converter’s sizes, and only there', () => {
    const legacy = (bytes: number, device = desktop) =>
      base({ mime: 'video/x-msvideo', strategies: ['ffmpeg'], facts: null, bytes, device });
    const big = preflight(legacy(LIMITS.ffmpegRefuseBytes + 1));
    expect(big.blocked).toBe(true);
    expect(big.items[0]).toMatchObject({
      id: 'too-large-ffmpeg',
      level: 'block',
      pill: 'Too large',
    });
    expect(big.items[0]!.text).toContain('500 MB');
    const large = preflight(legacy(LIMITS.ffmpegWarnBytes + 1));
    expect(large.blocked).toBe(false);
    expect(large.items.map((item) => item.id)).toEqual(['large-ffmpeg']);
    expect(ids(legacy(1e6, { ...desktop, isolated: false }))).toEqual(['ffmpeg-single-thread']);
    // The streaming engines have no size limit.
    expect(ids(base({ bytes: LIMITS.ffmpegRefuseBytes * 4 }))).toEqual([]);
  });

  it('blocks images a browser cannot decode and warns when decoding needs much of the memory', () => {
    const image = (facts: ImageFacts, over: Partial<PreflightInput> = {}) =>
      base({
        mime: 'image/png',
        target: 'image/webp',
        strategies: ['wasm', 'native'],
        facts,
        bytes: 5e6,
        ...over,
      });
    const huge = preflight(image(photo(20000, 20000)));
    expect(huge.blocked).toBe(true);
    expect(huge.items[0]).toMatchObject({ id: 'too-large-image', pill: 'Too large' });
    expect(huge.items[0]!.text).toContain(`${LIMITS.maxImageMegapixels} megapixels`);
    const big = preflight(image(photo(8000, 8000), { device: phone }));
    expect(big.blocked).toBe(false);
    expect(big.items.map((item) => item.id)).toEqual(['image-memory']);
    expect(big.items[0]!.text).toContain('2 GB');
    const small = preflight(image(photo(3000, 2000)));
    expect(small.items).toEqual([]);
    expect(small.engine).toBe('wasm');
    expect(small.summary).toContain('built into this page');
    const avif = preflight(image(photo(6000, 4000), { target: 'image/avif' }));
    expect(avif.items.map((item) => item.id)).toEqual(['slow-image']);
  });

  it('notes the GIF caps, the animation cap and the sequence limit', () => {
    const gif = preflight(
      base({ target: 'image/gif', strategies: ['native', 'ffmpeg'], facts: clip({ duration: 90 }) })
    );
    expect(gif.mode).toBe('draw');
    expect(gif.items.map((item) => item.id)).toEqual(['gif-length', 'gif-width']);
    expect(gif.items[0]!.text).toContain(`${LIMITS.gifMaxSeconds} s`);
    expect(gif.items[1]!.text).toContain(`${LIMITS.gifMaxWidth} px`);
    const trimmed = preflight(
      base({
        target: 'image/gif',
        strategies: ['native'],
        facts: clip({ duration: 90 }),
        options: { trim: { start: 10, end: 20 }, resize: { maxWidth: 480 } },
      })
    );
    expect(trimmed.items).toEqual([]);
    const animated: ImageFacts = {
      ...photo(400, 300),
      animated: true,
      frames: 10,
      animationSeconds: 2,
    };
    const loop = preflight(
      base({
        mime: 'image/gif',
        target: 'video/mp4',
        strategies: ['native'],
        facts: animated,
        options: { minSeconds: 1000 },
      })
    );
    expect(loop.items.map((item) => item.id)).toEqual(['animation-cap']);
    expect(loop.items[0]!.text).toContain('300 plays');
    const sequence = preflight(
      base({
        mime: 'image/jpeg',
        target: 'video/mp4',
        strategies: ['native'],
        facts: photo(100, 100),
        parts: LIMITS.sequenceMaxImages + 1,
      })
    );
    expect(sequence.blocked).toBe(true);
    expect(sequence.items[0]!.pill).toBe('Too many');
  });

  it('blocks a missing track before the handler would', () => {
    const silent = preflight(base({ target: 'audio/mpeg', facts: clip({ audio: [] }) }));
    expect(silent.blocked).toBe(true);
    expect(silent.items[0]).toMatchObject({ id: 'no-audio', pill: 'No audio' });
    const audioOnly = preflight(
      base({ target: 'image/png', strategies: ['native'], facts: clip({ video: null }) })
    );
    expect(audioOnly.items[0]).toMatchObject({ id: 'no-video', pill: 'No video' });
  });

  it('warns about large files on phones unless the streams are only copied', () => {
    expect(ids(base({ bytes: LIMITS.mobileWarnBytes + 1, device: phone }))).toEqual([]);
    expect(
      ids(base({ bytes: LIMITS.mobileWarnBytes + 1, device: phone, options: { quality: 0.5 } }))
    ).toEqual(['mobile-size']);
  });

  it('estimates from a measurement, and points at it when there is none', () => {
    const native = preflight(base({ options: { quality: 0.5 }, measured }));
    // 60 s at 30 fps of 1920×1080, against 240 fps at 640×360.
    expect(native.estimate).toBeCloseTo((1800 * 1920 * 1080) / (240 * 640 * 360), 3);
    const long = preflight(base({ options: { quality: 0.5 }, facts: clip({ duration: 20 * 60 }) }));
    expect(long.estimate).toBeNull();
    expect(long.items.map((item) => item.id)).toEqual(['long-reencode']);
    const image = preflight(
      base({
        mime: 'image/png',
        target: 'image/jpeg',
        strategies: ['wasm'],
        facts: photo(4000, 3000),
        measured,
      })
    );
    expect(image.estimate).toBeCloseTo((12 / 10) * 0.4, 3);
    const fallback = preflight(
      base({ mime: 'video/x-msvideo', strategies: ['ffmpeg'], facts: clip(), bytes: 1e6 })
    );
    expect(fallback.estimate).not.toBeNull();
    expect(preflight(base({})).estimate).toBeNull();
  });

  it('keeps every line short enough for a row', () => {
    const inputs = [
      base({ mime: 'video/x-msvideo', strategies: ['ffmpeg'], facts: null, bytes: 6e8 }),
      base({
        mime: 'image/png',
        target: 'image/webp',
        strategies: ['wasm'],
        facts: photo(20000, 20000),
      }),
      base({ target: 'image/gif', strategies: ['native'], facts: clip({ duration: 90 }) }),
      base({ target: 'audio/mpeg', facts: clip({ audio: [] }) }),
    ];
    for (const input of inputs) {
      for (const item of preflight(input).items) expect(item.text.length).toBeLessThanOrEqual(170);
    }
  });
});

describe('the copy rules mirror the plans', () => {
  it('audio: same codec, no change, a container that holds it', () => {
    const mp3 = { codec: 'mp3', channels: 2, sampleRate: 44100 };
    expect(audioCopies(mp3, 'audio/mpeg', {})).toBe(true);
    expect(audioCopies(mp3, 'audio/mpeg', { bitrateKbps: 128 })).toBe(false);
    expect(audioCopies(mp3, 'audio/mpeg', { sampleRate: 44100 })).toBe(true);
    expect(audioCopies(mp3, 'audio/mpeg', { sampleRate: 22050 })).toBe(false);
    expect(audioCopies(mp3, 'audio/wav', {})).toBe(false);
    const pcm = { codec: 'pcm-s16', channels: 2, sampleRate: 48000 };
    expect(audioCopies(pcm, 'audio/wav', {})).toBe(true);
    expect(audioCopies(pcm, 'audio/wav', { pcmFormat: 's24' })).toBe(false);
    expect(audioCopies({ ...pcm, codec: 'pcm-f32' }, 'audio/wav', {})).toBe(true);
    expect(audioCopies({ ...pcm, codec: 'pcm-f32' }, 'audio/aiff', {})).toBe(false);
    expect(audioCopies({ codec: 'aac', channels: 2, sampleRate: 48000 }, 'audio/mp4', {})).toBe(
      true
    );
    expect(audioCopies({ codec: null, channels: 2, sampleRate: 48000 }, 'audio/mp4', {})).toBe(
      false
    );
  });

  it('video: no change asked for, no rotation to bake, a container that holds it', () => {
    const avc = { codec: 'avc', width: 1920, height: 1080, rotation: 0 };
    expect(videoCopies(avc, 'video/mp4', {})).toBe(true);
    expect(videoCopies(avc, 'video/webm', {})).toBe(false);
    expect(videoCopies(avc, 'video/mp4', { resize: { maxWidth: 1280 } })).toBe(false);
    expect(videoCopies(avc, 'video/mp4', { resize: { maxWidth: 4000 } })).toBe(true);
    expect(videoCopies({ ...avc, rotation: 90 }, 'video/mp4', {})).toBe(true);
    expect(videoCopies({ ...avc, rotation: 90 }, 'video/webm', {})).toBe(false);
    expect(videoCopies(avc, 'video/mp4', { videoCodec: 'avc' })).toBe(true);
    expect(videoCopies(avc, 'video/mp4', { videoCodec: 'hevc' })).toBe(false);
    expect(videoCopies(avc, 'video/mp4', { frameRate: 24 })).toBe(false);
  });
});
