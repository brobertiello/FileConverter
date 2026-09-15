import { LIMITS } from '../config/limits';

/**
 * Turns device stats and optional measurements into short statements about what this machine
 * can convert and how long it takes. Pure, so the wording is unit-tested; the capabilities page
 * only renders the result as one-line bullets.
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

export type ImplicationIcon =
  'bolt' | 'shield' | 'memory' | 'storage' | 'download' | 'video' | 'thumbnail';

export interface Implication {
  id: string;
  icon: ImplicationIcon;
  /** One short line. */
  headline: string;
  /** Optional muted follow-up, also short. */
  detail?: string;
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

/** "under 1 s", "3.2 s", "26 s", "2 min". */
export function seconds(value: number): string {
  if (value < 1) return 'under 1 s';
  if (value < 10) return `${value.toFixed(1)} s`;
  if (value < 90) return `${Math.round(value)} s`;
  return `${Math.round(value / 60)} min`;
}

/** "under 1 s" or "~3.2 s": an estimate, so it carries a tilde unless it is already a bound. */
export function approx(value: number): string {
  return value < 1 ? seconds(value) : `~${seconds(value)}`;
}

/** The fallback's H.264 rate at 640×360 with four threads (docs/PERFORMANCE.md). */
const FFMPEG_FPS_AT_360P = 100;
/** Without cross-origin isolation the fallback runs on one thread. */
const FFMPEG_SINGLE_THREAD_FACTOR = 0.35;
/** Sources rarely say their frame rate up front; most are close to this. */
const ASSUMED_SOURCE_FPS = 30;

/**
 * Seconds to re-encode `duration` seconds of video at `width`×`height`: from the measured
 * WebCodecs rate for the native path (null until the user has measured), or from the fallback's
 * known rate, both scaled by the pixel count.
 */
export function transcodeSeconds(
  engine: 'native' | 'ffmpeg',
  duration: number,
  width: number,
  height: number,
  measured: Measurements | null | undefined,
  isolated: boolean
): number | null {
  const pixels = Math.max(1, width * height);
  const frames = Math.max(0, duration) * ASSUMED_SOURCE_FPS;
  let pixelsPerSecond: number;
  if (engine === 'native') {
    if (!measured?.videoFps) return null;
    pixelsPerSecond = measured.videoFps * measured.videoFrame.width * measured.videoFrame.height;
  } else {
    pixelsPerSecond = FFMPEG_FPS_AT_360P * 640 * 360 * (isolated ? 1 : FFMPEG_SINGLE_THREAD_FACTOR);
  }
  return (frames * pixels) / pixelsPerSecond;
}

/** Encode time of each image target relative to WebP, the one the measurement runs. */
const IMAGE_COST: Readonly<Record<string, number>> = {
  'image/webp': 1,
  'image/jpeg': 0.4,
  'image/png': 1.5,
  'image/avif': 6,
  'image/gif': 0.8,
  'image/bmp': 0.1,
  'image/x-icon': 0.3,
};

/** Seconds to encode `megapixels` into `target`, from the measured WebP rate; null unmeasured. */
export function imageSeconds(
  megapixels: number,
  target: string,
  measured: Measurements | null | undefined
): number | null {
  if (!measured?.webpMegapixelsPerSecond) return null;
  return (megapixels / measured.webpMegapixelsPerSecond) * (IMAGE_COST[target] ?? 1);
}

export function implications(device: DeviceSummary, measured?: Measurements | null): Implication[] {
  const out: Implication[] = [];
  const pool = poolSize(device.cores);
  const threads = ffmpegThreads(device.cores, device.isolated);
  const refuse = Math.round(LIMITS.ffmpegRefuseBytes / 1024 ** 2);
  const warn = Math.round(LIMITS.ffmpegWarnBytes / 1024 ** 2);

  out.push({
    id: 'parallel',
    icon: 'bolt',
    headline: `Up to ${pool} ${pool === 1 ? 'file' : 'files'} at once`,
    detail:
      device.cores === null
        ? 'core count not reported'
        : `${device.cores} cores · ffmpeg uses ${threads} ${threads === 1 ? 'thread' : 'threads'}`,
    tone: pool >= 3 ? 'good' : 'note',
  });

  out.push({
    id: 'isolation',
    icon: 'shield',
    headline: device.isolated ? 'Multithreaded WebAssembly' : 'Single-threaded WebAssembly',
    detail: device.isolated
      ? 'cross-origin isolated'
      : 'not cross-origin isolated · ffmpeg several times slower',
    tone: device.isolated ? 'good' : 'warn',
  });

  if (device.memoryGb !== null && device.memoryGb <= 4) {
    out.push({
      id: 'memory',
      icon: 'memory',
      headline: `About ${device.memoryGb} GB of memory`,
      detail: `large files may fail · ffmpeg warns at ${warn} MB, refuses at ${refuse} MB`,
      tone: 'warn',
    });
  } else if (device.mobile) {
    out.push({
      id: 'memory',
      icon: 'memory',
      headline: 'Phone or tablet memory',
      detail: `warning above ${Math.round(LIMITS.mobileWarnBytes / 1024 ** 2)} MB · ffmpeg refuses over ${refuse} MB`,
      tone: 'warn',
    });
  } else {
    out.push({
      id: 'memory',
      icon: 'memory',
      headline: device.memoryGb !== null ? `${device.memoryGb} GB of memory` : 'Desktop memory',
      detail: `everything streams except ffmpeg, which refuses files over ${refuse} MB`,
      tone: 'good',
    });
  }

  if (device.storageQuotaGb !== null) {
    const gb =
      device.storageQuotaGb >= 10
        ? String(Math.round(device.storageQuotaGb))
        : device.storageQuotaGb.toFixed(1);
    out.push({
      id: 'storage',
      icon: 'storage',
      headline: `${gb} GB of scratch space`,
      detail: 'large video outputs stream to disk, not memory',
      tone: device.storageQuotaGb >= 2 ? 'good' : 'warn',
    });
  }

  if (device.downlinkMbps !== null && device.downlinkMbps > 0) {
    const secs = (FFMPEG_CORE_MB * 8) / device.downlinkMbps;
    out.push({
      id: 'download',
      icon: 'download',
      headline: `ffmpeg core: ${approx(secs)} to fetch`,
      detail: `${FFMPEG_CORE_MB} MB, once · cached afterwards, offline too`,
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
        icon: 'video',
        headline: `10 s of 1080p re-encodes in ${approx(clip)}`,
        detail: `${Math.round(measured.videoFps)} fps at ${measured.videoFrame.width}×${measured.videoFrame.height} · ${measured.videoCodec ?? 'video'} ${measured.videoHardware ? 'hardware' : 'software'} · stream copies skip this`,
        tone: hdFps >= 60 ? 'good' : hdFps >= 20 ? 'note' : 'warn',
      });
    } else {
      out.push({
        id: 'video',
        icon: 'video',
        headline: 'No native video encoder',
        detail: 're-encodes use ffmpeg · ~50–100 fps at 640×360 on a desktop',
        tone: 'warn',
      });
    }
    if (measured.webpMegapixelsPerSecond !== null && measured.webpMegapixelsPerSecond > 0) {
      const photo = 12 / measured.webpMegapixelsPerSecond;
      out.push({
        id: 'image',
        icon: 'thumbnail',
        headline: `12 MP photo to WebP in ${approx(photo)}`,
        detail: `${measured.webpMegapixelsPerSecond.toFixed(1)} MP/s in a worker · JPEG faster, AVIF slower`,
        tone: photo <= 3 ? 'good' : 'note',
      });
    }
  }

  return out;
}
