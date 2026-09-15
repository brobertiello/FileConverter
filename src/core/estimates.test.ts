import { describe, expect, it } from 'vitest';
import {
  ffmpegThreads,
  imageSeconds,
  implications,
  poolSize,
  seconds,
  transcodeSeconds,
  type DeviceSummary,
  type Measurements,
} from './estimates';

const laptop: DeviceSummary = {
  cores: 8,
  memoryGb: 8,
  mobile: false,
  isolated: true,
  storageQuotaGb: 120,
  downlinkMbps: 50,
};

const byId = (device: DeviceSummary, measured?: Parameters<typeof implications>[1]) =>
  Object.fromEntries(implications(device, measured).map((item) => [item.id, item]));

describe('device implications', () => {
  it('sizes the pool and the ffmpeg threads like the runtime does', () => {
    expect(poolSize(1)).toBe(1);
    expect(poolSize(4)).toBe(3);
    expect(poolSize(16)).toBe(4);
    expect(ffmpegThreads(16, true)).toBe(4);
    expect(ffmpegThreads(4, true)).toBe(2);
    expect(ffmpegThreads(16, false)).toBe(1);
    expect(seconds(0.4)).toBe('under 1 s');
    expect(seconds(3.24)).toBe('3.2 s');
    expect(seconds(26.4)).toBe('26 s');
    expect(seconds(150)).toBe('3 min');
  });

  it('describes a laptop in one line each', () => {
    const items = byId(laptop);
    expect(items['parallel']!.headline).toBe('Up to 4 files at once');
    expect(items['parallel']!.detail).toBe('8 cores · ffmpeg uses 4 threads');
    expect(items['isolation']!.tone).toBe('good');
    expect(items['memory']!.headline).toBe('8 GB of memory');
    expect(items['memory']!.tone).toBe('good');
    expect(items['storage']!.headline).toBe('120 GB of scratch space');
    expect(items['download']!.headline).toBe('ffmpeg core: ~5.1 s to fetch');
    expect(items['video']).toBeUndefined();
    for (const item of Object.values(items)) {
      expect(item.headline.length).toBeLessThanOrEqual(48);
    }
  });

  it('warns on a small phone without isolation', () => {
    const items = byId({
      cores: 4,
      memoryGb: 2,
      mobile: true,
      isolated: false,
      storageQuotaGb: 1,
      downlinkMbps: 4,
    });
    expect(items['parallel']!.detail).toContain('1 thread');
    expect(items['isolation']!.tone).toBe('warn');
    expect(items['memory']!.tone).toBe('warn');
    expect(items['memory']!.detail).toContain('500 MB');
    expect(items['storage']!.tone).toBe('warn');
    expect(items['download']!.headline).toBe('ffmpeg core: ~64 s to fetch');
  });

  it('turns measurements into estimates', () => {
    const items = byId(laptop, {
      videoFps: 250,
      videoCodec: 'H.264',
      videoHardware: true,
      videoFrame: { width: 640, height: 360 },
      webpMegapixelsPerSecond: 6,
    });
    // 250 fps at 640×360 ≈ 27.8 fps at 1080p → 300 frames ≈ 10.8 s.
    expect(items['video']!.headline).toBe('10 s of 1080p re-encodes in ~11 s');
    expect(items['video']!.detail).toContain('H.264 hardware');
    expect(items['image']!.headline).toBe('12 MP photo to WebP in ~2.0 s');

    const none = byId(laptop, {
      videoFps: null,
      videoCodec: null,
      videoHardware: null,
      videoFrame: { width: 640, height: 360 },
      webpMegapixelsPerSecond: null,
    });
    expect(none['video']!.headline).toBe('No native video encoder');
    expect(none['image']).toBeUndefined();
  });

  it('scales the measured rates to a clip and a picture', () => {
    const measured: Measurements = {
      videoFps: 240,
      videoCodec: 'H.264',
      videoHardware: true,
      videoFrame: { width: 640, height: 360 },
      webpMegapixelsPerSecond: 10,
    };
    // 30 s at 30 fps of 1280×720 against 240 fps at 640×360: 900 frames × 4 / 240.
    expect(transcodeSeconds('native', 30, 1280, 720, measured, true)).toBeCloseTo(15, 3);
    expect(transcodeSeconds('native', 30, 1280, 720, null, true)).toBeNull();
    // The fallback has a known rate: 100 fps at 640×360 with four threads, a third of it alone.
    expect(transcodeSeconds('ffmpeg', 30, 640, 360, null, true)).toBeCloseTo(9, 3);
    expect(transcodeSeconds('ffmpeg', 30, 640, 360, null, false)).toBeCloseTo(9 / 0.35, 3);
    expect(imageSeconds(12, 'image/webp', measured)).toBeCloseTo(1.2, 3);
    expect(imageSeconds(12, 'image/avif', measured)).toBeCloseTo(7.2, 3);
    expect(imageSeconds(12, 'image/avif', null)).toBeNull();
  });
});
