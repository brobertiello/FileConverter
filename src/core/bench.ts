import { encodeWebp } from '../handlers/image/shared/encoders/webp';
import type { RgbaImage } from '../handlers/image/shared/types';
import type { Measurements } from './estimates';

/**
 * Two short measurements for the capabilities page, run inside a pool worker on request: a
 * WebCodecs encode of synthetic frames (the native video path) and a WebP encode of a synthetic
 * picture (the WebAssembly image path). Both use the same code the converter uses, so the numbers
 * are honest for this machine, and neither touches the network or the user's files.
 */

const FRAME = { width: 640, height: 360 };
const FRAMES = 90;
const IMAGE = { width: 1600, height: 1200 };

const CODECS: Array<{ codec: string; label: string }> = [
  { codec: 'avc1.42E01E', label: 'H.264' },
  { codec: 'vp09.00.10.08', label: 'VP9' },
  { codec: 'vp8', label: 'VP8' },
  { codec: 'av01.0.04M.08', label: 'AV1' },
];

/** A moving gradient so the encoder has real work to do on every frame. */
function paint(buffer: Uint8ClampedArray, width: number, height: number, phase: number): void {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      buffer[i] = (x + phase) & 0xff;
      buffer[i + 1] = (y * 2 + phase) & 0xff;
      buffer[i + 2] = ((x ^ y) + phase * 3) & 0xff;
      buffer[i + 3] = 255;
    }
  }
}

async function pickEncoder(): Promise<{
  config: VideoEncoderConfig;
  label: string;
  hardware: boolean;
} | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const { codec, label } of CODECS) {
    for (const acceleration of ['prefer-hardware', 'no-preference'] as const) {
      const config: VideoEncoderConfig = {
        codec,
        width: FRAME.width,
        height: FRAME.height,
        bitrate: 2_000_000,
        framerate: 30,
        hardwareAcceleration: acceleration,
        ...(codec.startsWith('avc1') ? { avc: { format: 'annexb' } } : {}),
      };
      try {
        const support = await VideoEncoder.isConfigSupported(config);
        if (support.supported)
          return { config, label, hardware: acceleration === 'prefer-hardware' };
      } catch {
        // Try the next combination.
      }
    }
  }
  return null;
}

async function measureVideo(): Promise<
  Pick<Measurements, 'videoFps' | 'videoCodec' | 'videoHardware'>
> {
  const picked = await pickEncoder();
  if (!picked) return { videoFps: null, videoCodec: null, videoHardware: null };
  const frames = [0, 1, 2].map((phase) => {
    const buffer = new Uint8ClampedArray(FRAME.width * FRAME.height * 4);
    paint(buffer, FRAME.width, FRAME.height, phase * 40);
    return buffer;
  });
  let encoded = 0;
  let failure: unknown = null;
  const encoder = new VideoEncoder({
    output: () => {
      encoded += 1;
    },
    error: (error) => {
      failure = error;
    },
  });
  try {
    encoder.configure(picked.config);
    const started = performance.now();
    for (let i = 0; i < FRAMES; i++) {
      const frame = new VideoFrame(frames[i % frames.length]!, {
        format: 'RGBA',
        codedWidth: FRAME.width,
        codedHeight: FRAME.height,
        timestamp: Math.round((i * 1_000_000) / 30),
      });
      encoder.encode(frame, { keyFrame: i % 30 === 0 });
      frame.close();
      // Keep the queue bounded so the measurement reflects the encoder, not memory pressure.
      while (encoder.encodeQueueSize > 8) await new Promise((resolve) => setTimeout(resolve, 2));
    }
    await encoder.flush();
    const seconds = (performance.now() - started) / 1000;
    if (failure || encoded === 0 || seconds <= 0) {
      return { videoFps: null, videoCodec: null, videoHardware: null };
    }
    return {
      videoFps: encoded / seconds,
      videoCodec: picked.label,
      videoHardware: picked.hardware,
    };
  } catch {
    return { videoFps: null, videoCodec: null, videoHardware: null };
  } finally {
    try {
      encoder.close();
    } catch {
      // Already closed after an error.
    }
  }
}

async function measureWebp(): Promise<number | null> {
  try {
    const data = new Uint8ClampedArray(IMAGE.width * IMAGE.height * 4);
    paint(data, IMAGE.width, IMAGE.height, 17);
    const image: RgbaImage = { data, width: IMAGE.width, height: IMAGE.height };
    // Warm the codec once so the first-load cost does not count as encode time.
    await encodeWebp({ data: data.slice(0, 64 * 64 * 4), width: 64, height: 64 }, {});
    const started = performance.now();
    await encodeWebp(image, { quality: 0.82, effort: 'balanced' });
    const seconds = (performance.now() - started) / 1000;
    return seconds > 0 ? (IMAGE.width * IMAGE.height) / 1e6 / seconds : null;
  } catch {
    return null;
  }
}

export async function runBenchmark(): Promise<Measurements> {
  const [video, webpMegapixelsPerSecond] = await Promise.all([measureVideo(), measureWebp()]);
  return { ...video, videoFrame: { ...FRAME }, webpMegapixelsPerSecond };
}
