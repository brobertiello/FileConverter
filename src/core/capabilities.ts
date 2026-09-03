import type { MimeType } from './types';

/**
 * Runtime capability probes (handoff §3.5). Support tables rot, so nothing in the app may
 * hardcode "browser X can't do Y": handlers and the planner ask these questions live.
 * DOM-free by design so the same module runs on the main thread and inside workers.
 */

export interface Capability {
  id: string;
  label: string;
  supported: boolean;
  detail?: string;
}

/* Minimal structural types for APIs that are missing from (or vary across) TS lib files. */
interface ConfigSupport {
  supported?: boolean;
}
interface EncoderStatic {
  isConfigSupported(config: Record<string, unknown>): Promise<ConfigSupport>;
}
interface ImageDecoderStatic {
  isTypeSupported(type: string): Promise<boolean>;
}
interface GlobalWithMedia {
  VideoEncoder?: EncoderStatic;
  AudioEncoder?: EncoderStatic;
  ImageDecoder?: ImageDecoderStatic;
  OffscreenCanvas?: unknown;
  showSaveFilePicker?: unknown;
  crossOriginIsolated?: boolean;
  SharedArrayBuffer?: unknown;
  navigator?: { storage?: { getDirectory?: unknown }; hardwareConcurrency?: number };
}

const g = globalThis as unknown as GlobalWithMedia;

/* Level 4.0 for H.264: the level in the codec string caps the frame size, and 720p exceeds 3.0. */
export const VIDEO_CODEC_PROBES: ReadonlyArray<{ id: string; label: string; codec: string }> = [
  { id: 'h264', label: 'H.264 / AVC encode', codec: 'avc1.42E028' },
  { id: 'hevc', label: 'H.265 / HEVC encode', codec: 'hvc1.1.6.L93.B0' },
  { id: 'vp9', label: 'VP9 encode', codec: 'vp09.00.10.08' },
  { id: 'av1', label: 'AV1 encode', codec: 'av01.0.04M.08' },
];

export const AUDIO_CODEC_PROBES: ReadonlyArray<{ id: string; label: string; codec: string }> = [
  { id: 'opus', label: 'Opus encode', codec: 'opus' },
  { id: 'aac', label: 'AAC encode', codec: 'mp4a.40.2' },
  { id: 'flac', label: 'FLAC encode', codec: 'flac' },
  { id: 'vorbis', label: 'Vorbis encode', codec: 'vorbis' },
  { id: 'mp3', label: 'MP3 encode (never native; expected false)', codec: 'mp3' },
];

export const CANVAS_ENCODE_PROBES: readonly MimeType[] = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
];

export async function probeVideoEncode(codec: string): Promise<boolean> {
  if (!g.VideoEncoder) return false;
  try {
    const result = await g.VideoEncoder.isConfigSupported({
      codec,
      width: 1280,
      height: 720,
      bitrate: 2_000_000,
      framerate: 30,
    });
    return result.supported === true;
  } catch {
    return false;
  }
}

export async function probeAudioEncode(codec: string): Promise<boolean> {
  if (!g.AudioEncoder) return false;
  try {
    const result = await g.AudioEncoder.isConfigSupported({
      codec,
      sampleRate: 48_000,
      numberOfChannels: 2,
      bitrate: 128_000,
    });
    return result.supported === true;
  } catch {
    return false;
  }
}

const canvasEncodeCache = new Map<MimeType, Promise<boolean>>();

/**
 * Browsers silently fall back to PNG when `convertToBlob` gets a type they cannot encode, so
 * the only honest check is to encode a 1x1 canvas and compare the resulting type.
 */
export function probeCanvasEncode(mime: MimeType): Promise<boolean> {
  let cached = canvasEncodeCache.get(mime);
  if (!cached) {
    cached = (async () => {
      if (typeof OffscreenCanvas === 'undefined') return false;
      try {
        const canvas = new OffscreenCanvas(1, 1);
        const ctx = canvas.getContext('2d');
        if (!ctx) return false;
        const blob = await canvas.convertToBlob({ type: mime });
        return blob.type === mime;
      } catch {
        return false;
      }
    })();
    canvasEncodeCache.set(mime, cached);
  }
  return cached;
}

export async function probeImageDecode(mime: MimeType): Promise<boolean | null> {
  if (!g.ImageDecoder) return null;
  try {
    return await g.ImageDecoder.isTypeSupported(mime);
  } catch {
    return false;
  }
}

/** Full dump for the capabilities debug page and for bug reports. */
export async function probeCapabilities(): Promise<Capability[]> {
  const out: Capability[] = [
    {
      id: 'cross-origin-isolated',
      label: 'Cross-origin isolated (SharedArrayBuffer, multithreaded WASM)',
      supported: g.crossOriginIsolated === true && typeof g.SharedArrayBuffer !== 'undefined',
    },
    {
      id: 'offscreen-canvas',
      label: 'OffscreenCanvas',
      supported: typeof g.OffscreenCanvas !== 'undefined',
    },
    {
      id: 'webcodecs-video',
      label: 'WebCodecs VideoEncoder',
      supported: typeof g.VideoEncoder !== 'undefined',
    },
    {
      id: 'webcodecs-audio',
      label: 'WebCodecs AudioEncoder',
      supported: typeof g.AudioEncoder !== 'undefined',
    },
    {
      id: 'image-decoder',
      label: 'WebCodecs ImageDecoder',
      supported: typeof g.ImageDecoder !== 'undefined',
    },
    {
      id: 'opfs',
      label: 'Origin Private File System',
      supported: typeof g.navigator?.storage?.getDirectory === 'function',
    },
    {
      id: 'save-file-picker',
      label: 'showSaveFilePicker (streamed downloads)',
      supported: typeof g.showSaveFilePicker === 'function',
    },
    {
      id: 'hardware-concurrency',
      label: 'Logical CPU cores',
      supported: (g.navigator?.hardwareConcurrency ?? 0) > 1,
      detail: String(g.navigator?.hardwareConcurrency ?? 'unknown'),
    },
    {
      id: 'ffmpeg-core',
      label: 'ffmpeg.wasm fallback (32 MB core, fetched only when needed)',
      supported: typeof WebAssembly !== 'undefined' && typeof Worker !== 'undefined',
      detail:
        g.crossOriginIsolated === true && typeof g.SharedArrayBuffer !== 'undefined'
          ? 'multithreaded core'
          : 'single-threaded core (page is not cross-origin isolated)',
    },
  ];

  for (const probe of VIDEO_CODEC_PROBES) {
    out.push({
      id: `video-${probe.id}`,
      label: probe.label,
      supported: await probeVideoEncode(probe.codec),
      detail: probe.codec,
    });
  }
  for (const probe of AUDIO_CODEC_PROBES) {
    out.push({
      id: `audio-${probe.id}`,
      label: probe.label,
      supported: await probeAudioEncode(probe.codec),
      detail: probe.codec,
    });
  }
  for (const mime of CANVAS_ENCODE_PROBES) {
    out.push({
      id: `canvas-${mime}`,
      label: `Canvas encode ${mime}`,
      supported: await probeCanvasEncode(mime),
    });
  }
  for (const mime of ['image/heic', 'image/avif', 'image/webp'] as const) {
    const supported = await probeImageDecode(mime);
    out.push({
      id: `decode-${mime}`,
      label: `ImageDecoder ${mime}`,
      supported: supported === true,
      ...(supported === null ? { detail: 'ImageDecoder unavailable' } : {}),
    });
  }
  return out;
}
