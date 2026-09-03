import { describe, expect, it } from 'vitest';
import { ffmpegThreads, implications, poolSize, type DeviceSummary } from './estimates';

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
  });

  it('describes a laptop', () => {
    const items = byId(laptop);
    expect(items['parallel']!.title).toBe('4 files at a time');
    expect(items['parallel']!.text).toContain('4 threads');
    expect(items['isolation']!.tone).toBe('good');
    expect(items['memory']!.tone).toBe('good');
    expect(items['storage']!.title).toBe('120 GB of scratch space');
    expect(items['download']!.title).toContain('about 5.1 s');
    expect(items['video']).toBeUndefined();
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
    expect(items['parallel']!.text).toContain('1 thread');
    expect(items['isolation']!.tone).toBe('warn');
    expect(items['memory']!.tone).toBe('warn');
    expect(items['memory']!.text).toContain('500 MB');
    expect(items['storage']!.tone).toBe('warn');
    expect(items['download']!.title).toContain('about 64 s');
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
    expect(items['video']!.title).toBe('Video re-encode: about 11 s per 10 s of 1080p');
    expect(items['video']!.text).toContain('hardware acceleration');
    expect(items['image']!.title).toBe('Photo to WebP: about 2.0 s per 12 MP');

    const none = byId(laptop, {
      videoFps: null,
      videoCodec: null,
      videoHardware: null,
      videoFrame: { width: 640, height: 360 },
      webpMegapixelsPerSecond: null,
    });
    expect(none['video']!.title).toBe('No WebCodecs video encoder');
    expect(none['image']).toBeUndefined();
  });
});
