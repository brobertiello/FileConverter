/**
 * Core contracts shared by the UI (main thread), the planner, and the conversion workers.
 * Everything in this file must stay DOM-free so it type-checks under the WebWorker lib too.
 */

/** A MIME type string such as `image/png`. Canonical values live in `formats.ts`. */
export type MimeType = `${string}/${string}`;

export type MediaCategory = 'image' | 'audio' | 'video' | 'other';

/**
 * How a handler gets the job done. The planner prefers strategies in an order that depends on
 * the media category (see `planner.ts`): remux (no re-encode) always wins, ffmpeg.wasm always
 * comes last, and native vs targeted WASM is decided per category.
 */
export type HandlerStrategy = 'remux' | 'native' | 'wasm' | 'ffmpeg';

/** Default preference: hardware-accelerated native paths beat WASM (right for audio and video). */
export const STRATEGY_ORDER: readonly HandlerStrategy[] = ['remux', 'native', 'wasm', 'ffmpeg'];

/** Drives lazy-loading and "this may take a while" UI warnings. */
export type HandlerCost = 'trivial' | 'light' | 'heavy';

export type License =
  | 'native'
  | 'MIT'
  | 'ISC'
  | 'BSD-2-Clause'
  | 'BSD-3-Clause'
  | 'Apache-2.0'
  | 'MPL-2.0'
  | 'LGPL-2.1'
  | 'LGPL-3.0'
  | 'GPL-2.0'
  | 'GPL-3.0'
  | 'AGPL-3.0';

/**
 * Patent-murky capabilities. A handler that declares one is only offered when the matching
 * switch in `config/legal.ts` is open. Turning a gate off hides the option in the UI and makes
 * the planner skip the handler without touching handler code. Gates also apply to option
 * values: a closed `hevc-encode` gate removes H.265 from the codec choices.
 */
export type LegalGate = 'hevc-encode' | 'aac-encode' | 'heic-encode';

export interface ConversionPair {
  input: MimeType;
  output: MimeType;
}

export interface ResizeOptions {
  /** Longest allowed width in pixels; aspect ratio is always preserved. */
  maxWidth?: number;
  /** Longest allowed height in pixels; aspect ratio is always preserved. */
  maxHeight?: number;
  /** Uniform scale factor (0 < scale <= 1). Applied before the max constraints. */
  scale?: number;
}

export type EncodeEffort = 'fast' | 'balanced' | 'slow';

/** Video codecs the app can ask for. Names follow WebCodecs/mediabunny conventions. */
export type VideoCodecChoice = 'avc' | 'hevc' | 'vp9' | 'vp8' | 'av1';

export interface TrimOptions {
  /** Seconds from the start. */
  start?: number;
  /** Seconds from the start (exclusive end). */
  end?: number;
}

/**
 * Options are one open bag so the worker boundary stays simple. Handlers read only the fields
 * they understand and ignore the rest; the options drawer decides what to show per target.
 */
export interface ConvertOptions {
  /** Lossy quality in [0, 1]. For video this maps onto a bitrate preset for the resolution. */
  quality?: number;
  /** Lossless mode for targets that support it (WebP, AVIF). */
  lossless?: boolean;
  /** Encoder effort: trades time for size. Maps to codec-specific speed or level settings. */
  effort?: EncodeEffort;
  resize?: ResizeOptions;
  /** Fill colour used when a target without alpha receives transparent pixels. */
  background?: string;
  /** Metadata policy. `strip` is the privacy default (see docs/ARCHITECTURE.md). */
  metadata?: 'strip' | 'keep';
  /** When keeping metadata, also keep GPS location. Off by default (privacy). */
  keepGps?: boolean;
  /** Images: carry the embedded colour profile when the target can hold it. On by default. */
  keepIcc?: boolean;
  /** Audio: carry album art along with the tags. On by default. */
  keepArtwork?: boolean;
  /** ICO output: pixel sizes of the icons to include. */
  icoSizes?: number[];
  /** Vector sources: width in pixels to rasterise at (height follows the aspect ratio). */
  rasterWidth?: number;
  /** Video: codec for the output container. Unset means "keep the source codec when possible". */
  videoCodec?: VideoCodecChoice;
  /** Video: explicit bitrate in kbps; overrides the quality preset. */
  videoBitrateKbps?: number;
  /** Video: output frame rate cap. */
  frameRate?: number;
  /** Video and audio: keep only this time range. */
  trim?: TrimOptions;
  /** Video → GIF: frames per second. */
  gifFps?: number;
  /** Audio: target bitrate in kbps for lossy codecs; overrides the quality preset. */
  bitrateKbps?: number;
  /** Audio: target sample rate in Hz. */
  sampleRate?: number;
  /** Audio: channel count. */
  channels?: 1 | 2;
  /** Audio: PCM sample format for WAV and AIFF output. */
  pcmFormat?: 's16' | 's24' | 'f32';

  /** Animated image → video: how many times the animation plays (1 = once). */
  repeat?: number;
  /** Animated image → video: keep repeating until the output lasts at least this many seconds. */
  minSeconds?: number;

  /** Audio → video: what fills the picture. `artwork` falls back to `color` when there is none. */
  stillSource?: 'artwork' | 'color' | 'image';
  /** Audio → video: how the picture fits the frame. `blur` fills behind a contained picture. */
  stillFit?: 'cover' | 'contain' | 'blur';
  /** Synthesised video (audio → video, image sequences): the frame size. */
  framePreset?: FramePreset;
  /** Audio → video: draw the title and artist from the tags onto the frame. */
  titleOverlay?: boolean;

  /** Video → image: seconds into the video for the single frame. Default 0. */
  frameTime?: number;
  /** Video → image: one frame, or a contact sheet (experimental). */
  frameMode?: 'single' | 'sheet';
  sheet?: SheetOptions;

  /** Audio → image: which picture to draw. */
  audioImage?: 'waveform' | 'spectrogram';
  /** Audio → image: output size in pixels. */
  imageSize?: { width: number; height: number };
  waveform?: WaveformOptions;
  spectrogram?: SpectrogramOptions;

  /** Image sequence → video or GIF. */
  sequence?: SequenceOptions;
}

/** Frame sizes for video the app draws itself. `source` keeps the picture's own size. */
export type FramePreset = 'source' | '1080p' | '720p' | 'square' | 'vertical';

export interface SheetOptions {
  /** A grid, one horizontal strip, or one vertical strip. */
  layout?: 'grid' | 'row' | 'column';
  /** How many frames to sample, evenly spaced. */
  count?: number;
  columns?: number;
  /** Width of each thumbnail in pixels. */
  thumbWidth?: number;
  /** Print the time under each frame. On by default. */
  timestamps?: boolean;
  /** A header line with the file's name, duration and size. On by default. */
  header?: boolean;
  /** Sample the nearest keyframes instead of exact times: faster, less evenly spaced. */
  keyframesOnly?: boolean;
}

export interface WaveformOptions {
  style?: 'filled' | 'bars' | 'line' | 'mirror';
  /** CSS colour of the waveform. */
  color?: string;
  /** CSS colour behind it, or `transparent`. */
  background?: string;
  /** One shape for all channels, or one per channel stacked. */
  channels?: 'mixed' | 'stacked';
  /** Scale the loudest peak to the full height. On by default. */
  normalize?: boolean;
}

export interface SpectrogramOptions {
  /** FFT size in samples; larger is finer in frequency and coarser in time. */
  window?: 1024 | 2048 | 4096;
  colorMap?: 'magma' | 'viridis' | 'gray';
  /** Logarithmic frequency axis (closer to how pitch is heard). */
  logFrequency?: boolean;
}

export interface SequenceOptions {
  /** Natural file-name order, the order the files were added, or EXIF capture time. */
  order?: 'name' | 'added' | 'captured';
  /** `timelapse` shows each image for one frame at `fps`; `slideshow` holds each for `secondsPerImage`. */
  mode?: 'timelapse' | 'slideshow';
  fps?: number;
  secondsPerImage?: number;
  /** How each image fits the frame; `contain` letterboxes onto `background`. */
  fit?: 'cover' | 'contain';
  /** Slideshow only: dissolve between images. */
  crossfade?: boolean;
}

export type ConvertPhase =
  'loading' | 'decoding' | 'converting' | 'encoding' | 'muxing' | 'finalizing';

export interface ConvertProgress {
  phase: ConvertPhase;
  /** 0..1 within the whole job. Use NaN when the phase length is unknown (indeterminate). */
  ratio: number;
}

export type ProgressCallback = (progress: ConvertProgress) => void;

export interface InputPart {
  blob: Blob;
  mime: MimeType;
  /** Original file name, for handlers that care about sidecars or tag defaults. */
  name: string;
}

export interface ConvertInput extends InputPart {
  /** A companion file the conversion draws on: the background picture for audio → video. */
  attachment?: InputPart;
  /** An ordered image sequence (images → video). `blob` is then the first part. */
  parts?: InputPart[];
}

export interface ConvertResult {
  blob: Blob;
  mime: MimeType;
  /** Human-readable notes about anything dropped or altered (tracks, metadata, alpha, frames). */
  warnings: string[];
  /** Pixel size of the output, for the result card. */
  dimensions?: { width: number; height: number };
  /** Duration in seconds, for audio and video results. */
  duration?: number;
}

/** Static, cheap-to-load description of a handler. Safe to import on the main thread. */
export interface HandlerMeta {
  /** Stable identifier such as `canvas-image`, `image-codecs`, `mediabunny-remux`. */
  id: string;
  label: string;
  category: MediaCategory;
  inputs: readonly MimeType[];
  outputs: readonly MimeType[];
  strategy: HandlerStrategy;
  cost: HandlerCost;
  license: License;
  legalGate?: LegalGate;
  /**
   * Where `convert` runs. Almost everything runs in a worker; `main` is the documented
   * exception for work that needs the DOM (rasterising SVG through the browser's own renderer).
   */
  runsOn?: 'worker' | 'main';
  /**
   * Offered only while the experimental switch is on. Says nothing about correctness: these are
   * conversions whose interface or output is still being explored (a contact sheet, a waveform).
   */
  experimental?: boolean;
  /**
   * What the handler takes: one file (the default) or an ordered image sequence. Sequence
   * handlers are only offered to sequence jobs, and never to single files.
   */
  accepts?: 'file' | 'sequence';
}

/**
 * The full handler. Lives in a module that is only imported (dynamically) inside a worker, so
 * heavy WASM never lands in the main bundle.
 */
export interface FormatHandler extends HandlerMeta {
  /**
   * Runtime capability check for one input/output pair. Browser support tables rot; this must
   * probe the actual environment (`VideoEncoder.isConfigSupported`, a 1x1 `convertToBlob`, ...).
   */
  isSupported(pair: ConversionPair): Promise<boolean>;
  convert(
    input: ConvertInput,
    output: MimeType,
    options: ConvertOptions,
    onProgress: ProgressCallback,
    /** Only main-thread handlers receive one; worker handlers are cancelled by termination. */
    signal?: AbortSignal
  ): Promise<ConvertResult>;
}

/**
 * Registry entry: metadata plus a loader. `probe` is an optional *cheap* main-thread check
 * (for example `typeof VideoEncoder !== 'undefined'`) that lets the planner drop handlers before
 * paying for a download. The definitive check is `FormatHandler.isSupported` inside the worker.
 */
export interface HandlerManifest extends HandlerMeta {
  probe?: (pair: ConversionPair) => Promise<boolean>;
  load: () => Promise<FormatHandler>;
}
