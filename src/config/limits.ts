/**
 * Size thresholds. Only the ffmpeg.wasm path needs hard limits: it loads the whole file into a
 * 32-bit WASM heap. mediabunny and the native paths stream. Numbers come from handoff §5 and
 * are meant to be tuned against real hardware (open question #3).
 */
const MB = 1024 * 1024;

export const LIMITS = {
  /** ffmpeg.wasm: refuse above this. */
  ffmpegRefuseBytes: 500 * MB,
  /** ffmpeg.wasm: warn above this. */
  ffmpegWarnBytes: 200 * MB,
  /** Any path on a mobile browser: warn above this (iOS memory limits are tight). */
  mobileWarnBytes: 150 * MB,
  /** Image megapixels above which AVIF encode and video→GIF get an explicit slowness warning. */
  slowImageMegapixels: 12,
  /** Refuse to decode images above this many megapixels (canvas and WASM heaps both give up). */
  maxImageMegapixels: 80,
  /** Video→GIF caps. */
  gifMaxSeconds: 30,
  gifMaxWidth: 720,
  /** Animated image → video: longest output, whatever the repeat count asks for. */
  animatedMaxSeconds: 600,
  /** Images → video: how many images one sequence may hold. */
  sequenceMaxImages: 2000,
  /** Worker pool size: hardwareConcurrency - 1, clamped to [1, workerPoolMax]. */
  workerPoolMax: 4,
} as const;

export function isLikelyMobile(userAgent: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
}
