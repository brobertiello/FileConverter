import { LIMITS } from '../config/limits';

/**
 * Turns device stats and optional measurements into plain statements about what this machine
 * can convert and how long it takes. Pure, so the wording is unit-tested; the capabilities page
 * only renders the result.
 */

export interface DeviceSummary {
  cores: number | null;
  memoryGb: number | null;
  mobile: boolean;
  isolated: boolean;
  storageQuotaGb: number | null;
  downlinkMbps: number | null;
}

export interface Measurements {
  /** Frames per second of a short WebCodecs encode at `videoFrame` size; null when no encoder. */
  videoFps: number | null;
  videoCodec: string | null;
  videoHardware: boolean | null;
  videoFrame: { width: number; height: number };
  /** Megapixels per second for a WebP encode in a worker; null when the codec failed to load. */
  webpMegapixelsPerSecond: number | null;
}

export interface Implication {
  id: string;
  title: string;
  text: string;
  tone: 'good' | 'note' | 'warn';
}

/** Mirrors the pool sizing in `src/core/worker/pool.ts`. */
export function poolSize(cores: number | null): number {
  return Math.max(1, Math.min(LIMITS.workerPoolMax, (cores ?? 2) - 1));
}

/** Mirrors `threadBudget` in the ffmpeg handler. */
export function ffmpegThreads(cores: number | null, isolated: boolean): number {
  if (!isolated) return 1;
  return Math.max(1, Math.min(4, Math.floor((cores ?? 2) / 2)));
}

const FFMPEG_CORE_MB = 32;
const HD_FRAME = 1920 * 1080;
const CLIP_FRAMES = 300; // 10 s at 30 fps

function seconds(value: number): string {
  if (value < 1) return 'under a second';
  if (value < 10) return `about ${value.toFixed(1)} s`;
  if (value < 90) return `about ${Math.round(value)} s`;
  return `about ${Math.round(value / 60)} min`;
}

export function implications(device: DeviceSummary, measured?: Measurements | null): Implication[] {
  const out: Implication[] = [];
  const pool = poolSize(device.cores);
  const threads = ffmpegThreads(device.cores, device.isolated);

  out.push({
    id: 'parallel',
    title: `${pool} ${pool === 1 ? 'file' : 'files'} at a time`,
    text:
      device.cores === null
        ? 'The browser does not say how many cores it has, so the converter assumes a small machine.'
        : `${device.cores} logical cores: up to ${pool} conversions run in parallel, and the ffmpeg fallback uses ${threads} ${threads === 1 ? 'thread' : 'threads'}.`,
    tone: pool >= 3 ? 'good' : 'note',
  });

  out.push({
    id: 'isolation',
    title: device.isolated ? 'Multithreaded WebAssembly' : 'Single-threaded WebAssembly',
    text: device.isolated
      ? 'The page is cross-origin isolated, so the multithreaded ffmpeg core and threaded codecs are available.'
      : 'The page is not cross-origin isolated (a proxy may be stripping headers), so the fallback converter runs single-threaded and several times slower.',
    tone: device.isolated ? 'good' : 'warn',
  });

  const refuse = Math.round(LIMITS.ffmpegRefuseBytes / 1024 ** 2);
  const warn = Math.round(LIMITS.ffmpegWarnBytes / 1024 ** 2);
  if (device.memoryGb !== null && device.memoryGb <= 4) {
    out.push({
      id: 'memory',
      title: `About ${device.memoryGb} GB of memory`,
      text: `Tight for large files: the ffmpeg fallback keeps the whole file in memory (warns above ${warn} MB, refuses above ${refuse} MB), and browsers on small devices can run out well before that. Native and WebAssembly paths stream, so images and most video remuxes are fine.`,
      tone: 'warn',
    });
  } else if (device.mobile) {
    out.push({
      id: 'memory',
      title: 'Phone or tablet memory',
      text: `Mobile browsers get far less memory than laptops. Files above ${Math.round(LIMITS.mobileWarnBytes / 1024 ** 2)} MB get a warning here, and the ffmpeg fallback refuses anything above ${refuse} MB.`,
      tone: 'warn',
    });
  } else {
    out.push({
      id: 'memory',
      title:
        device.memoryGb !== null ? `At least ${device.memoryGb} GB of memory` : 'Desktop memory',
      text: `Comfortable for everything the native and WebAssembly paths do; they stream. Only the ffmpeg fallback holds the whole file: it warns above ${warn} MB and refuses above ${refuse} MB.`,
      tone: 'good',
    });
  }

  if (device.storageQuotaGb !== null) {
    out.push({
      id: 'storage',
      title: `${device.storageQuotaGb >= 10 ? Math.round(device.storageQuotaGb) : device.storageQuotaGb.toFixed(1)} GB of scratch space`,
      text: "Large video outputs stream into the browser's private storage instead of memory, so a multi-gigabyte remux is limited by this quota, not by RAM. The space is released as soon as the download is ready.",
      tone: device.storageQuotaGb >= 2 ? 'good' : 'warn',
    });
  }

  if (device.downlinkMbps !== null && device.downlinkMbps > 0) {
    const secs = (FFMPEG_CORE_MB * 8) / device.downlinkMbps;
    out.push({
      id: 'download',
      title: `ffmpeg core: ${seconds(secs)} to fetch`,
      text: `The ${FFMPEG_CORE_MB} MB fallback engine downloads once, the first time a legacy format needs it, and stays cached for later visits, offline included.`,
      tone: secs > 30 ? 'warn' : 'note',
    });
  }

  if (measured) {
    if (measured.videoFps !== null && measured.videoFps > 0) {
      const perPixel = measured.videoFps * (measured.videoFrame.width * measured.videoFrame.height);
      const hdFps = perPixel / HD_FRAME;
      const clip = CLIP_FRAMES / hdFps;
      out.push({
        id: 'video',
        title: `Video re-encode: ${seconds(clip)} per 10 s of 1080p`,
        text: `Measured ${Math.round(measured.videoFps)} fps encoding ${measured.videoFrame.width}×${measured.videoFrame.height} ${measured.videoCodec ?? 'video'} with ${measured.videoHardware ? 'hardware acceleration' : 'a software encoder'}, which scales to roughly ${Math.round(hdFps)} fps at 1080p. Stream copies (MOV → MP4 with the same codec) skip encoding entirely and run at disk speed.`,
        tone: hdFps >= 60 ? 'good' : hdFps >= 20 ? 'note' : 'warn',
      });
    } else {
      out.push({
        id: 'video',
        title: 'No WebCodecs video encoder',
        text: 'This browser cannot encode video natively, so re-encodes fall back to ffmpeg in WebAssembly: roughly 50–100 fps at 640×360 on a desktop, several times slower at 1080p. Stream copies are unaffected.',
        tone: 'warn',
      });
    }
    if (measured.webpMegapixelsPerSecond !== null && measured.webpMegapixelsPerSecond > 0) {
      const photo = 12 / measured.webpMegapixelsPerSecond;
      out.push({
        id: 'image',
        title: `Photo to WebP: ${seconds(photo)} per 12 MP`,
        text: `Measured ${measured.webpMegapixelsPerSecond.toFixed(1)} megapixels per second in a worker. JPEG encodes are a little faster, AVIF several times slower.`,
        tone: photo <= 3 ? 'good' : 'note',
      });
    }
  }

  return out;
}
