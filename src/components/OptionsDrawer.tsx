import type { ReactNode } from 'react';
import { isGateOpen } from '../config/legal';
import { labelForMime } from '../core/formats';
import { formatClock } from '../core/time';
import type {
  ConvertOptions,
  EncodeEffort,
  ResizeOptions,
  SequenceOptions,
  SheetOptions,
  SpectrogramOptions,
  TrimOptions,
  VideoCodecChoice,
  WaveformOptions,
} from '../core/types';
import { DEFAULT_AVIF_QUALITY } from '../handlers/image/shared/encoders/avif';
import { DEFAULT_ICO_SIZES, ICO_SIZE_CHOICES } from '../handlers/image/shared/encoders/ico';
import { DEFAULT_JPEG_QUALITY } from '../handlers/image/shared/encoders/jpeg';
import { DEFAULT_WEBP_QUALITY } from '../handlers/image/shared/encoders/webp';
import { attachBackground } from '../core/run';
import { useJobs, type Job } from '../store/jobs';
import { HELP } from './help';
import { InfoTip } from './InfoTip';
import { PropertiesPanel } from './PropertiesPanel';
import {
  AUDIO_BITRATES,
  AUDIO_DEFAULT_BITRATE,
  AUDIO_TARGET_SET,
  LOSSY_AUDIO_TARGETS,
  LOSSY_TARGETS,
  PCM_TARGETS,
  SAMPLE_RATES,
  VIDEO_CODEC_CHOICES,
  VIDEO_INPUTS,
  VIDEO_TARGETS,
  compact,
  forcesReencode,
  resizeMode,
  type ResizeMode,
} from './optionsSummary';

const LOSSLESS_CAPABLE: ReadonlySet<string> = new Set(['image/webp', 'image/avif']);
const EFFORT_CAPABLE: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
]);
const NEEDS_BACKGROUND: ReadonlySet<string> = new Set(['image/jpeg', 'image/bmp', 'image/gif']);

const DEFAULT_QUALITY: Record<string, number> = {
  'image/jpeg': DEFAULT_JPEG_QUALITY,
  'image/webp': DEFAULT_WEBP_QUALITY,
  'image/avif': DEFAULT_AVIF_QUALITY,
};

type OptionsPatch = { [K in keyof ConvertOptions]?: ConvertOptions[K] | undefined };
type ResizePatch = { [K in keyof ResizeOptions]?: ResizeOptions[K] | undefined };
type TrimPatch = { [K in keyof TrimOptions]?: TrimOptions[K] | undefined };
type SheetPatch = { [K in keyof SheetOptions]?: SheetOptions[K] | undefined };
type SequencePatch = { [K in keyof SequenceOptions]?: SequenceOptions[K] | undefined };
type WaveformPatch = { [K in keyof WaveformOptions]?: WaveformOptions[K] | undefined };
type SpectrogramPatch = { [K in keyof SpectrogramOptions]?: SpectrogramOptions[K] | undefined };

const IMAGE_SIZE_PRESETS: Array<{ label: string; width: number; height: number }> = [
  { label: 'Wide banner', width: 1600, height: 400 },
  { label: 'Full HD', width: 1920, height: 1080 },
  { label: 'Square', width: 1080, height: 1080 },
  { label: 'Small strip', width: 800, height: 200 },
];

/** A labelled control: the label text sits above the field. */
function Field({
  label,
  info,
  children,
}: {
  label: ReactNode;
  /** Shown behind a small "i" at the top right of the field. */
  info?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1 text-slate-300">
      <span className="flex items-center justify-between gap-2 text-xs font-medium text-slate-400">
        <span className="min-w-0 flex-1">{label}</span>
        {info && <InfoTip text={info} />}
      </span>
      {children}
    </label>
  );
}

function Check({
  label,
  info,
  children,
}: {
  label: ReactNode;
  info?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="flex items-center gap-2 self-end py-1 text-slate-300">
      {children}
      <span className="min-w-0 flex-1">{label}</span>
      {info && <InfoTip text={info} />}
    </label>
  );
}

function GroupLabel({ children, info }: { children: ReactNode; info?: ReactNode }) {
  return (
    <p className="section-label flex items-center justify-between gap-2 pt-1 sm:col-span-2">
      <span>{children}</span>
      {info && <InfoTip text={info} className="normal-case tracking-normal" />}
    </p>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs text-slate-500 sm:col-span-2">{children}</p>;
}

export function OptionsDrawer({ job }: { job: Job }) {
  const updateJob = useJobs((state) => state.updateJob);
  const applyOptionsToAll = useJobs((state) => state.applyOptionsToAll);
  const jobCount = useJobs((state) => state.jobs.length);
  const experimental = useJobs((state) => state.settings.experimental);

  const { options, target } = job;
  const input = job.detection?.mime ?? null;
  if (!target) return null;

  const set = (patch: OptionsPatch) => {
    const next: ConvertOptions = { ...options };
    for (const key of Object.keys(patch) as Array<keyof ConvertOptions>) delete next[key];
    updateJob(job.id, { options: { ...next, ...compact<ConvertOptions>(patch) } });
  };
  const setResize = (patch: ResizePatch | undefined) => {
    if (!patch) return set({ resize: undefined });
    const resize = compact<ResizeOptions>(patch);
    set({ resize: Object.keys(resize).length ? resize : undefined });
  };
  const setTrim = (patch: TrimPatch) => {
    const trim = compact<TrimOptions>({ ...options.trim, ...patch });
    set({ trim: Object.keys(trim).length ? trim : undefined });
  };

  const isVideoTarget = VIDEO_TARGETS.has(target);
  const isAudioTarget = AUDIO_TARGET_SET.has(target);
  const isVideoInput = input !== null && VIDEO_INPUTS.has(input);
  const isImageInput = input !== null && input.startsWith('image/');
  const isAudioInput = input !== null && input.startsWith('audio/');
  const isGifFromVideo = target === 'image/gif' && isVideoInput;
  /** An animated image becoming a video: every frame is re-encoded, nothing can be copied. */
  const isAnimatedToVideo = isVideoTarget && isImageInput && job.parts === null;
  /** Audio becoming a video with a still picture. */
  const isAudioToVideo = isVideoTarget && isAudioInput;
  /** Video the app draws itself: no source stream to copy, so quality always applies. */
  const isSynthVideo = isAnimatedToVideo || isAudioToVideo || job.parts !== null;
  const hasArt = job.facts?.kind === 'media' && job.facts.artwork > 0;
  const stillSource =
    options.stillSource ?? (job.attachment ? 'image' : hasArt ? 'artwork' : 'color');
  /** Several images folded into one job: a timelapse, slideshow or animated GIF. */
  const isSequence = job.parts !== null;
  /** Audio drawn as a waveform or spectrogram (experimental). */
  const isAudioPicture = isAudioInput && !isVideoTarget && !isAudioTarget;
  const isTimeBased =
    (isVideoTarget && !isImageInput) || isAudioTarget || isGifFromVideo || isAudioPicture;
  const isImageTarget = !isVideoTarget && !isAudioTarget && !isGifFromVideo && !isSequence;
  const seq = options.sequence ?? {};
  const setSequence = (patch: SequencePatch) => {
    const next = compact<SequenceOptions>({ ...options.sequence, ...patch });
    set({ sequence: Object.keys(next).length ? next : undefined });
  };
  const setWaveform = (patch: WaveformPatch) => {
    const next = compact<WaveformOptions>({ ...options.waveform, ...patch });
    set({ waveform: Object.keys(next).length ? next : undefined });
  };
  const setSpectrogram = (patch: SpectrogramPatch) => {
    const next = compact<SpectrogramOptions>({ ...options.spectrogram, ...patch });
    set({ spectrogram: Object.keys(next).length ? next : undefined });
  };
  const setImageSize = (width: number | undefined, height: number | undefined) =>
    set({
      imageSize: {
        width: width ?? options.imageSize?.width ?? 1600,
        height: height ?? options.imageSize?.height ?? 400,
      },
    });
  const quality = Math.round((options.quality ?? DEFAULT_QUALITY[target] ?? 0.7) * 100);
  const mode: ResizeMode = resizeMode(options);
  const idFor = (name: string) => `${job.id}-${name}`;
  const numberOrUndefined = (value: string) => (value ? Number(value) : undefined);
  const reencode = forcesReencode(options) || isSynthVideo;
  const codecChoices = (VIDEO_CODEC_CHOICES[target] ?? []).filter((c) => isGateOpen(c.gate));
  const showResize =
    input !== 'image/svg+xml' &&
    !isAudioTarget &&
    !isSequence &&
    !isAudioPicture &&
    !isAudioToVideo &&
    (!isVideoTarget || reencode) &&
    !(isVideoInput && isImageTarget && options.frameMode === 'sheet');
  const repeatValue =
    options.minSeconds !== undefined
      ? `min-${options.minSeconds}`
      : options.repeat !== undefined && options.repeat > 1
        ? `x${options.repeat}`
        : 'once';
  /** A video becoming a picture: one frame, or (experimental) a contact sheet. */
  const isFrameGrab = isVideoInput && isImageTarget;
  const isSheet = isFrameGrab && options.frameMode === 'sheet';
  const duration = job.facts?.kind === 'media' ? job.facts.duration : undefined;
  const sheet = options.sheet ?? {};
  const setSheet = (patch: SheetPatch) => {
    const next = compact<SheetOptions>({ ...options.sheet, ...patch });
    set({ sheet: Object.keys(next).length ? next : undefined });
  };

  return (
    <div
      className="mt-3 grid gap-x-4 gap-y-3 rounded-xl border border-slate-800/80 bg-slate-950/60 p-4 text-sm sm:grid-cols-2"
      data-testid="options-drawer"
    >
      {isVideoTarget && (
        <>
          <GroupLabel info={isSynthVideo ? HELP.group.videoDrawn : HELP.group.video}>
            Video
          </GroupLabel>
          <Field label="Video codec" info={HELP.field.codec}>
            <select
              className="field"
              data-testid="video-codec"
              value={options.videoCodec ?? ''}
              onChange={(e) =>
                set({ videoCodec: (e.target.value || undefined) as VideoCodecChoice | undefined })
              }
            >
              <option value="">
                {isSynthVideo
                  ? `Default for ${labelForMime(target)}`
                  : `Keep the source codec when ${labelForMime(target)} allows it`}
              </option>
              {codecChoices.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          {!isSynthVideo && (
            <Check
              label="Re-encode video (choose quality, size, frame rate)"
              info={HELP.field.reencode}
            >
              <input
                type="checkbox"
                className="checkbox"
                data-testid="reencode-toggle"
                checked={reencode}
                onChange={(e) =>
                  e.target.checked
                    ? set({ quality: 0.7 })
                    : set({
                        quality: undefined,
                        videoBitrateKbps: undefined,
                        frameRate: undefined,
                        resize: undefined,
                      })
                }
              />
            </Check>
          )}
          {reencode && (
            <>
              <Field
                label={
                  <span className="flex justify-between">
                    <span>Quality</span>
                    <span className="tabular-nums text-slate-300">
                      {options.videoBitrateKbps ? `${options.videoBitrateKbps} kbps` : quality}
                    </span>
                  </span>
                }
                info={HELP.field.quality}
              >
                <input
                  type="range"
                  min={1}
                  max={100}
                  className="field"
                  value={quality}
                  disabled={options.videoBitrateKbps !== undefined}
                  data-testid="quality-slider"
                  onChange={(e) => set({ quality: Number(e.target.value) / 100 })}
                />
              </Field>
              <Field label="Bitrate override (kbps, optional)" info={HELP.field.bitrate}>
                <input
                  type="number"
                  min={50}
                  className="field"
                  placeholder="from quality"
                  value={options.videoBitrateKbps ?? ''}
                  onChange={(e) => set({ videoBitrateKbps: numberOrUndefined(e.target.value) })}
                />
              </Field>
              {!isSynthVideo && (
                <Field label="Frame rate cap (fps, optional)" info={HELP.field.frameRate}>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    className="field"
                    placeholder="keep"
                    value={options.frameRate ?? ''}
                    onChange={(e) => set({ frameRate: numberOrUndefined(e.target.value) })}
                  />
                </Field>
              )}
            </>
          )}
          {!isSynthVideo && (
            <Note>
              With everything left as is, the audio and video streams are copied without re-encoding
              whenever {labelForMime(target)} can hold them: fast and lossless.
            </Note>
          )}
          {isAudioToVideo && (
            <Note>
              The audio is copied as it is when {labelForMime(target)} can hold its codec, and
              re-encoded otherwise. Quality applies to the picture only.
            </Note>
          )}
        </>
      )}

      {isAudioToVideo && (
        <>
          <GroupLabel info={HELP.group.still}>Picture</GroupLabel>
          <Field label="What to show" info={HELP.field.stillSource}>
            <select
              className="field"
              data-testid="still-source"
              value={stillSource}
              onChange={(e) =>
                set({ stillSource: e.target.value as ConvertOptions['stillSource'] })
              }
            >
              {hasArt && <option value="artwork">The cover art in the file</option>}
              <option value="color">A solid colour</option>
              <option value="image">A picture of your choice</option>
            </select>
          </Field>
          {stillSource === 'image' && (
            <Field label={job.attachment ? `Picture: ${job.attachment.file.name}` : 'Picture file'}>
              <input
                type="file"
                accept="image/*"
                data-testid="background-file"
                className="block w-full cursor-pointer text-xs text-slate-400 file:mr-2 file:cursor-pointer file:rounded-md file:border-0 file:bg-slate-800 file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-slate-200 hover:file:bg-slate-700"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  if (file) void attachBackground(job.id, file);
                  e.target.value = '';
                }}
              />
            </Field>
          )}
          {stillSource !== 'color' && (
            <Field label="Fit" info={HELP.field.fit}>
              <select
                className="field"
                data-testid="still-fit"
                value={options.stillFit ?? 'contain'}
                onChange={(e) =>
                  set({
                    stillFit:
                      e.target.value === 'contain'
                        ? undefined
                        : (e.target.value as ConvertOptions['stillFit']),
                  })
                }
              >
                <option value="contain">Fit inside the frame</option>
                <option value="cover">Fill the frame (crops the edges)</option>
                <option value="blur">Fit over a blurred copy of itself</option>
              </select>
            </Field>
          )}
          <Field label="Frame size" info={HELP.field.framePreset}>
            <select
              className="field"
              data-testid="frame-preset"
              value={options.framePreset ?? 'source'}
              onChange={(e) =>
                set({
                  framePreset:
                    e.target.value === 'source'
                      ? undefined
                      : (e.target.value as ConvertOptions['framePreset']),
                })
              }
            >
              <option value="source">
                {stillSource === 'color' ? '1280×720' : "The picture's own size (up to 1920 px)"}
              </option>
              <option value="1080p">1920×1080, landscape</option>
              <option value="720p">1280×720, landscape</option>
              <option value="square">1080×1080, square</option>
              <option value="vertical">1080×1920, vertical</option>
            </select>
          </Field>
          <Check label="Write the title and artist onto the picture" info={HELP.field.titleOverlay}>
            <input
              type="checkbox"
              className="checkbox"
              data-testid="title-overlay"
              checked={options.titleOverlay === true}
              onChange={(e) => set({ titleOverlay: e.target.checked ? true : undefined })}
            />
          </Check>
          <Field label="Background colour">
            <span className="flex items-center gap-2">
              <input
                type="color"
                className="field"
                data-testid="background-color"
                value={options.background ?? '#0f172a'}
                onChange={(e) => set({ background: e.target.value })}
              />
              <span className="font-mono text-xs text-slate-400">
                {options.background ?? '#0f172a'}
              </span>
            </span>
          </Field>
        </>
      )}

      {isAnimatedToVideo && (
        <>
          <GroupLabel info={HELP.group.animation}>Animation</GroupLabel>
          <Field label="Play" info={HELP.field.repeat}>
            <select
              className="field"
              data-testid="repeat-select"
              value={repeatValue}
              onChange={(e) => {
                const value = e.target.value;
                if (value.startsWith('x'))
                  set({ repeat: Number(value.slice(1)), minSeconds: undefined });
                else if (value.startsWith('min-'))
                  set({ repeat: undefined, minSeconds: Number(value.slice(4)) });
                else set({ repeat: undefined, minSeconds: undefined });
              }}
            >
              <option value="once">Once (frames keep their own timing)</option>
              <option value="x2">Twice</option>
              <option value="x3">3 times</option>
              <option value="x5">5 times</option>
              <option value="min-10">Repeat until at least 10 s</option>
              <option value="min-15">Repeat until at least 15 s</option>
              <option value="min-30">Repeat until at least 30 s</option>
            </select>
          </Field>
          <Field label="Behind transparent areas" info={HELP.field.background}>
            <span className="flex items-center gap-2">
              <input
                type="color"
                className="field"
                data-testid="background-color"
                value={options.background ?? '#ffffff'}
                onChange={(e) => set({ background: e.target.value })}
              />
              <span className="font-mono text-xs text-slate-400">
                {options.background ?? '#ffffff'}
              </span>
            </span>
          </Field>
        </>
      )}

      {isAudioTarget && (
        <>
          <GroupLabel info={HELP.group.audio}>Audio</GroupLabel>
          {LOSSY_AUDIO_TARGETS.has(target) && (
            <Field label="Bitrate" info={HELP.field.audioBitrate}>
              <select
                className="field"
                data-testid="audio-bitrate"
                value={options.bitrateKbps ?? AUDIO_DEFAULT_BITRATE[target] ?? 192}
                onChange={(e) => set({ bitrateKbps: Number(e.target.value) })}
              >
                {(AUDIO_BITRATES[target] ?? [128, 192, 256]).map((kbps) => (
                  <option key={kbps} value={kbps}>
                    {kbps} kbps{kbps === AUDIO_DEFAULT_BITRATE[target] ? ' (default)' : ''}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {PCM_TARGETS.has(target) && (
            <Field label="Sample format" info={HELP.field.pcm}>
              <select
                className="field"
                data-testid="pcm-format"
                value={options.pcmFormat ?? ''}
                onChange={(e) =>
                  set({ pcmFormat: (e.target.value || undefined) as ConvertOptions['pcmFormat'] })
                }
              >
                <option value="">Keep the source depth (16-bit for compressed sources)</option>
                <option value="s16">16-bit</option>
                <option value="s24">24-bit</option>
                {target === 'audio/wav' && <option value="f32">32-bit float</option>}
              </select>
            </Field>
          )}
          <Field label="Sample rate" info={HELP.field.sampleRate}>
            <select
              className="field"
              data-testid="sample-rate"
              value={options.sampleRate ?? ''}
              onChange={(e) => set({ sampleRate: numberOrUndefined(e.target.value) })}
            >
              <option value="">Keep</option>
              {SAMPLE_RATES.map((rate) => (
                <option key={rate} value={rate}>
                  {rate / 1000} kHz
                </option>
              ))}
            </select>
          </Field>
          <Field label="Channels">
            <select
              className="field"
              data-testid="channels"
              value={options.channels ?? ''}
              onChange={(e) =>
                set({
                  channels: (numberOrUndefined(e.target.value) as 1 | 2 | undefined) ?? undefined,
                })
              }
            >
              <option value="">Keep</option>
              <option value="2">Stereo</option>
              <option value="1">Mono</option>
            </select>
          </Field>
          {isVideoInput && <Note>Only the audio track is kept.</Note>}
        </>
      )}

      {isGifFromVideo && (
        <>
          <GroupLabel info={HELP.group.gif}>GIF</GroupLabel>
          <Field label="Frames per second">
            <input
              type="number"
              min={1}
              max={30}
              className="field"
              data-testid="gif-fps"
              value={options.gifFps ?? 12}
              onChange={(e) => set({ gifFps: numberOrUndefined(e.target.value) })}
            />
          </Field>
        </>
      )}

      {isTimeBased && (
        <div className="flex flex-col gap-1 text-slate-300">
          <span className="flex items-center justify-between gap-2 text-xs font-medium text-slate-400">
            <span>Trim (seconds)</span>
            <InfoTip text={HELP.field.trim} />
          </span>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              step={0.1}
              className="field w-24"
              aria-label="Trim start"
              data-testid="trim-start"
              placeholder="start"
              value={options.trim?.start ?? ''}
              onChange={(e) => setTrim({ start: numberOrUndefined(e.target.value) })}
            />
            <span className="text-slate-500">to</span>
            <input
              type="number"
              min={0}
              step={0.1}
              className="field w-24"
              aria-label="Trim end"
              data-testid="trim-end"
              placeholder="end"
              value={options.trim?.end ?? ''}
              onChange={(e) => setTrim({ end: numberOrUndefined(e.target.value) })}
            />
          </div>
        </div>
      )}

      {isFrameGrab && (
        <>
          <GroupLabel info={HELP.group.frame}>Frame</GroupLabel>
          {(experimental || isSheet) && (
            <Field label="What to make" info={HELP.field.frameMode}>
              <select
                className="field"
                data-testid="frame-mode"
                value={options.frameMode ?? 'single'}
                onChange={(e) =>
                  set({ frameMode: e.target.value === 'sheet' ? 'sheet' : undefined })
                }
              >
                <option value="single">One frame</option>
                <option value="sheet">Contact sheet (experimental)</option>
              </select>
            </Field>
          )}
          {!isSheet && (
            <Field
              label={
                <span className="flex justify-between">
                  <span>Time</span>
                  <span className="tabular-nums text-slate-300">
                    {formatClock(options.frameTime ?? 0)}
                  </span>
                </span>
              }
            >
              <span className="flex items-center gap-2">
                {duration !== undefined && duration > 0 && (
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, Math.floor(duration * 10) / 10)}
                    step={0.1}
                    className="field"
                    aria-label="Frame time"
                    data-testid="frame-time-slider"
                    value={Math.min(options.frameTime ?? 0, duration)}
                    onChange={(e) => set({ frameTime: Number(e.target.value) || undefined })}
                  />
                )}
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  className="field w-24"
                  aria-label="Frame time in seconds"
                  data-testid="frame-time"
                  placeholder="0"
                  value={options.frameTime ?? ''}
                  onChange={(e) => set({ frameTime: numberOrUndefined(e.target.value) })}
                />
                <span className="text-slate-500">s</span>
              </span>
            </Field>
          )}
          {isSheet && (
            <>
              <Field label="Layout">
                <select
                  className="field"
                  data-testid="sheet-layout"
                  value={sheet.layout ?? 'grid'}
                  onChange={(e) =>
                    setSheet({
                      layout:
                        e.target.value === 'grid'
                          ? undefined
                          : (e.target.value as SheetOptions['layout']),
                    })
                  }
                >
                  <option value="grid">Grid</option>
                  <option value="row">One row (filmstrip)</option>
                  <option value="column">One column</option>
                </select>
              </Field>
              <Field label="Frames">
                <input
                  type="number"
                  min={1}
                  max={100}
                  className="field"
                  data-testid="sheet-count"
                  value={sheet.count ?? 12}
                  onChange={(e) => setSheet({ count: numberOrUndefined(e.target.value) })}
                />
              </Field>
              {(sheet.layout ?? 'grid') === 'grid' && (
                <Field label="Columns">
                  <input
                    type="number"
                    min={1}
                    max={20}
                    className="field"
                    data-testid="sheet-columns"
                    value={sheet.columns ?? 4}
                    onChange={(e) => setSheet({ columns: numberOrUndefined(e.target.value) })}
                  />
                </Field>
              )}
              <Field label="Thumbnail width (px)">
                <input
                  type="number"
                  min={32}
                  max={1920}
                  className="field"
                  data-testid="sheet-thumb"
                  value={sheet.thumbWidth ?? 320}
                  onChange={(e) => setSheet({ thumbWidth: numberOrUndefined(e.target.value) })}
                />
              </Field>
              <Check label="Time under each frame">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={sheet.timestamps !== false}
                  onChange={(e) => setSheet({ timestamps: e.target.checked ? undefined : false })}
                />
              </Check>
              <Check label="Header with name, length and size">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={sheet.header !== false}
                  onChange={(e) => setSheet({ header: e.target.checked ? undefined : false })}
                />
              </Check>
              <Check
                label="Nearest keyframes only (faster, less even)"
                info={HELP.field.keyframesOnly}
              >
                <input
                  type="checkbox"
                  className="checkbox"
                  data-testid="sheet-keyframes"
                  checked={sheet.keyframesOnly === true}
                  onChange={(e) => setSheet({ keyframesOnly: e.target.checked ? true : undefined })}
                />
              </Check>
              <Field label="Background">
                <span className="flex items-center gap-2">
                  <input
                    type="color"
                    className="field"
                    value={options.background ?? '#0f172a'}
                    onChange={(e) => set({ background: e.target.value })}
                  />
                  <span className="font-mono text-xs text-slate-400">
                    {options.background ?? '#0f172a'}
                  </span>
                </span>
              </Field>
            </>
          )}
        </>
      )}

      {isSequence && (
        <>
          <GroupLabel info={HELP.group.sequence}>Sequence</GroupLabel>
          <Field label="Order" info={HELP.field.sequenceOrder}>
            <select
              className="field"
              data-testid="sequence-order"
              value={seq.order ?? 'name'}
              onChange={(e) =>
                setSequence({
                  order:
                    e.target.value === 'name'
                      ? undefined
                      : (e.target.value as SequenceOptions['order']),
                })
              }
            >
              <option value="name">By file name (natural order)</option>
              <option value="captured">By capture time (EXIF)</option>
              <option value="added">As added</option>
            </select>
          </Field>
          <Field label="Mode" info={HELP.field.sequenceMode}>
            <select
              className="field"
              data-testid="sequence-mode"
              value={seq.mode ?? 'timelapse'}
              onChange={(e) =>
                setSequence({ mode: e.target.value === 'slideshow' ? 'slideshow' : undefined })
              }
            >
              <option value="timelapse">Timelapse (one frame per image)</option>
              <option value="slideshow">Slideshow (hold each image)</option>
            </select>
          </Field>
          {(seq.mode ?? 'timelapse') === 'timelapse' ? (
            <Field label="Frames per second">
              <input
                type="number"
                min={1}
                max={60}
                className="field"
                data-testid="sequence-fps"
                value={seq.fps ?? 12}
                onChange={(e) => setSequence({ fps: numberOrUndefined(e.target.value) })}
              />
            </Field>
          ) : (
            <Field label="Seconds per image">
              <input
                type="number"
                min={0.5}
                max={60}
                step={0.5}
                className="field"
                data-testid="sequence-seconds"
                value={seq.secondsPerImage ?? 3}
                onChange={(e) =>
                  setSequence({ secondsPerImage: numberOrUndefined(e.target.value) })
                }
              />
            </Field>
          )}
          {seq.mode === 'slideshow' && target !== 'image/gif' && (
            <Check label="Dissolve between images">
              <input
                type="checkbox"
                className="checkbox"
                data-testid="sequence-crossfade"
                checked={seq.crossfade === true}
                onChange={(e) => setSequence({ crossfade: e.target.checked ? true : undefined })}
              />
            </Check>
          )}
          <Field label="Fit" info={HELP.field.fit}>
            <select
              className="field"
              data-testid="sequence-fit"
              value={seq.fit ?? 'contain'}
              onChange={(e) =>
                setSequence({ fit: e.target.value === 'cover' ? 'cover' : undefined })
              }
            >
              <option value="contain">Fit inside the frame (letterbox)</option>
              <option value="cover">Fill the frame (crop)</option>
            </select>
          </Field>
          <Field label="Frame size" info={HELP.field.framePreset}>
            <select
              className="field"
              data-testid="frame-preset"
              value={options.framePreset ?? 'source'}
              onChange={(e) =>
                set({
                  framePreset:
                    e.target.value === 'source'
                      ? undefined
                      : (e.target.value as ConvertOptions['framePreset']),
                })
              }
            >
              <option value="source">The first image's size (up to 1920 px)</option>
              <option value="1080p">1920×1080, landscape</option>
              <option value="720p">1280×720, landscape</option>
              <option value="square">1080×1080, square</option>
              <option value="vertical">1080×1920, vertical</option>
            </select>
          </Field>
          <Field label="Background">
            <span className="flex items-center gap-2">
              <input
                type="color"
                className="field"
                value={options.background ?? '#0f172a'}
                onChange={(e) => set({ background: e.target.value })}
              />
              <span className="font-mono text-xs text-slate-400">
                {options.background ?? '#0f172a'}
              </span>
            </span>
          </Field>
        </>
      )}

      {isAudioPicture && (
        <>
          <GroupLabel info={HELP.group.audioPicture}>Picture</GroupLabel>
          <Field label="Kind" info={HELP.field.pictureKind}>
            <select
              className="field"
              data-testid="audio-image"
              value={options.audioImage ?? 'waveform'}
              onChange={(e) =>
                set({ audioImage: e.target.value === 'spectrogram' ? 'spectrogram' : undefined })
              }
            >
              <option value="waveform">Waveform</option>
              {target !== 'image/svg+xml' && <option value="spectrogram">Spectrogram</option>}
            </select>
          </Field>
          <Field label="Size (px)" info={HELP.field.imageSize}>
            <span className="flex items-center gap-2">
              <input
                type="number"
                min={16}
                max={8192}
                className="field w-24"
                aria-label="Picture width"
                data-testid="image-width"
                value={options.imageSize?.width ?? 1600}
                onChange={(e) => setImageSize(numberOrUndefined(e.target.value), undefined)}
              />
              <span className="text-slate-500">×</span>
              <input
                type="number"
                min={16}
                max={4096}
                className="field w-24"
                aria-label="Picture height"
                data-testid="image-height"
                value={options.imageSize?.height ?? 400}
                onChange={(e) => setImageSize(undefined, numberOrUndefined(e.target.value))}
              />
              <select
                className="field w-auto"
                aria-label="Size preset"
                value=""
                onChange={(e) => {
                  const preset = IMAGE_SIZE_PRESETS[Number(e.target.value)];
                  if (preset) setImageSize(preset.width, preset.height);
                }}
              >
                <option value="">Presets</option>
                {IMAGE_SIZE_PRESETS.map((preset, index) => (
                  <option key={preset.label} value={index}>
                    {preset.label} ({preset.width}×{preset.height})
                  </option>
                ))}
              </select>
            </span>
          </Field>
          {(options.audioImage ?? 'waveform') === 'waveform' ? (
            <>
              <Field label="Style">
                <select
                  className="field"
                  data-testid="waveform-style"
                  value={options.waveform?.style ?? 'filled'}
                  onChange={(e) =>
                    setWaveform({
                      style:
                        e.target.value === 'filled'
                          ? undefined
                          : (e.target.value as WaveformOptions['style']),
                    })
                  }
                >
                  <option value="filled">Filled</option>
                  <option value="mirror">Mirrored (symmetric)</option>
                  <option value="bars">Bars</option>
                  <option value="line">Outline</option>
                </select>
              </Field>
              <Field label="Channels" info={HELP.field.channels}>
                <select
                  className="field"
                  data-testid="waveform-channels"
                  value={options.waveform?.channels ?? 'mixed'}
                  onChange={(e) =>
                    setWaveform({ channels: e.target.value === 'stacked' ? 'stacked' : undefined })
                  }
                >
                  <option value="mixed">One shape for all channels</option>
                  <option value="stacked">One lane per channel</option>
                </select>
              </Field>
              <Field label="Colour">
                <span className="flex items-center gap-2">
                  <input
                    type="color"
                    className="field"
                    data-testid="waveform-color"
                    value={options.waveform?.color ?? '#38bdf8'}
                    onChange={(e) => setWaveform({ color: e.target.value })}
                  />
                  <span className="font-mono text-xs text-slate-400">
                    {options.waveform?.color ?? '#38bdf8'}
                  </span>
                </span>
              </Field>
              <Field label="Background">
                <span className="flex items-center gap-2">
                  <input
                    type="color"
                    className="field"
                    disabled={options.waveform?.background === 'transparent'}
                    value={
                      options.waveform?.background && options.waveform.background !== 'transparent'
                        ? options.waveform.background
                        : '#0f172a'
                    }
                    onChange={(e) => setWaveform({ background: e.target.value })}
                  />
                  <label className="flex items-center gap-1.5 text-xs text-slate-400">
                    <input
                      type="checkbox"
                      className="checkbox"
                      data-testid="waveform-transparent"
                      checked={options.waveform?.background === 'transparent'}
                      onChange={(e) =>
                        setWaveform({ background: e.target.checked ? 'transparent' : undefined })
                      }
                    />
                    Transparent
                  </label>
                </span>
              </Field>
              <Check label="Scale the loudest peak to the full height" info={HELP.field.normalize}>
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={options.waveform?.normalize !== false}
                  onChange={(e) => setWaveform({ normalize: e.target.checked ? undefined : false })}
                />
              </Check>
            </>
          ) : (
            <>
              <Field label="Window" info={HELP.field.window}>
                <select
                  className="field"
                  data-testid="spectrogram-window"
                  value={options.spectrogram?.window ?? 2048}
                  onChange={(e) =>
                    setSpectrogram({
                      window:
                        Number(e.target.value) === 2048
                          ? undefined
                          : (Number(e.target.value) as SpectrogramOptions['window']),
                    })
                  }
                >
                  <option value={1024}>1024 samples (sharper in time)</option>
                  <option value={2048}>2048 samples</option>
                  <option value={4096}>4096 samples (sharper in pitch)</option>
                </select>
              </Field>
              <Field label="Colours" info={HELP.field.colorMap}>
                <select
                  className="field"
                  data-testid="spectrogram-colors"
                  value={options.spectrogram?.colorMap ?? 'magma'}
                  onChange={(e) =>
                    setSpectrogram({
                      colorMap:
                        e.target.value === 'magma'
                          ? undefined
                          : (e.target.value as SpectrogramOptions['colorMap']),
                    })
                  }
                >
                  <option value="magma">Magma</option>
                  <option value="viridis">Viridis</option>
                  <option value="gray">Greyscale</option>
                </select>
              </Field>
              <Check label="Logarithmic frequency axis" info={HELP.field.logFrequency}>
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={options.spectrogram?.logFrequency !== false}
                  onChange={(e) =>
                    setSpectrogram({ logFrequency: e.target.checked ? undefined : false })
                  }
                />
              </Check>
            </>
          )}
        </>
      )}

      {isImageTarget && !isAudioPicture && <GroupLabel info={HELP.group.image}>Image</GroupLabel>}

      {!isVideoTarget && LOSSY_TARGETS.has(target) && (
        <Field
          label={
            <span className="flex justify-between">
              <span>Quality</span>
              <span className="tabular-nums text-slate-300">
                {options.lossless ? 'lossless' : quality}
              </span>
            </span>
          }
          info={HELP.field.quality}
        >
          <input
            type="range"
            min={1}
            max={100}
            className="field"
            value={quality}
            disabled={options.lossless === true}
            data-testid="quality-slider"
            onChange={(e) => set({ quality: Number(e.target.value) / 100 })}
          />
        </Field>
      )}

      {LOSSLESS_CAPABLE.has(target) && (
        <Check label="Lossless" info={HELP.field.lossless}>
          <input
            type="checkbox"
            className="checkbox"
            checked={options.lossless === true}
            onChange={(e) => set({ lossless: e.target.checked ? true : undefined })}
          />
        </Check>
      )}

      {EFFORT_CAPABLE.has(target) && (
        <Field label="Effort" info={HELP.field.effort}>
          <select
            className="field"
            value={options.effort ?? 'balanced'}
            onChange={(e) => set({ effort: e.target.value as EncodeEffort })}
          >
            <option value="fast">Fast (bigger file)</option>
            <option value="balanced">Balanced</option>
            <option value="slow">Thorough (smaller file, slower)</option>
          </select>
        </Field>
      )}

      {input === 'image/svg+xml' && (
        <Field label="Render width (px)" info={HELP.field.rasterWidth}>
          <input
            type="number"
            min={1}
            max={16384}
            className="field"
            placeholder="from the SVG"
            data-testid="raster-width"
            value={options.rasterWidth ?? ''}
            onChange={(e) => set({ rasterWidth: numberOrUndefined(e.target.value) })}
          />
        </Field>
      )}

      {showResize && (
        <div className="flex flex-col gap-1 text-slate-300">
          <span className="flex items-center justify-between gap-2">
            <label htmlFor={idFor('resize')} className="text-xs font-medium text-slate-400">
              Resize
            </label>
            <InfoTip text={HELP.field.resize} />
          </span>
          <select
            id={idFor('resize')}
            className="field"
            value={mode}
            data-testid="resize-mode"
            onChange={(e) => {
              const next = e.target.value as ResizeMode;
              if (next === 'none') setResize(undefined);
              else if (next === 'scale') setResize({ scale: 0.5 });
              else
                setResize({
                  maxWidth: isGifFromVideo ? 480 : 1920,
                  maxHeight: isGifFromVideo ? 480 : 1920,
                });
            }}
          >
            <option value="none">Original size</option>
            <option value="fit">Fit within</option>
            <option value="scale">Scale by percent</option>
          </select>
          {mode === 'fit' && (
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                className="field w-24"
                aria-label="Max width"
                value={options.resize?.maxWidth ?? ''}
                onChange={(e) =>
                  setResize({ ...options.resize, maxWidth: numberOrUndefined(e.target.value) })
                }
              />
              <span className="text-slate-500">×</span>
              <input
                type="number"
                min={1}
                className="field w-24"
                aria-label="Max height"
                value={options.resize?.maxHeight ?? ''}
                onChange={(e) =>
                  setResize({ ...options.resize, maxHeight: numberOrUndefined(e.target.value) })
                }
              />
              <span className="text-slate-500">px</span>
            </div>
          )}
          {mode === 'scale' && (
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={100}
                className="field w-24"
                aria-label="Scale percent"
                data-testid="scale-percent"
                value={Math.round((options.resize?.scale ?? 1) * 100)}
                onChange={(e) =>
                  setResize({
                    scale: Math.min(100, Math.max(1, Number(e.target.value) || 1)) / 100,
                  })
                }
              />
              <span className="text-slate-500">%</span>
            </div>
          )}
        </div>
      )}

      {NEEDS_BACKGROUND.has(target) && !isGifFromVideo && !isFrameGrab && !isSequence && (
        <Field label="Background for transparent areas" info={HELP.field.background}>
          <span className="flex items-center gap-2">
            <input
              type="color"
              className="field"
              value={options.background ?? '#ffffff'}
              onChange={(e) => set({ background: e.target.value })}
            />
            <span className="font-mono text-xs text-slate-400">
              {options.background ?? '#ffffff'}
            </span>
          </span>
        </Field>
      )}

      {target === 'image/x-icon' && (
        <fieldset className="flex flex-col gap-1 text-slate-300 sm:col-span-2">
          <legend className="flex items-center gap-2 text-xs font-medium text-slate-400">
            Icon sizes
            <InfoTip text={HELP.field.icoSizes} />
          </legend>
          <div className="flex flex-wrap gap-3 pt-1">
            {ICO_SIZE_CHOICES.map((size) => {
              const chosen = options.icoSizes ?? DEFAULT_ICO_SIZES;
              return (
                <label key={size} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={chosen.includes(size)}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...chosen, size]
                        : chosen.filter((s) => s !== size);
                      set({ icoSizes: next.length ? next : undefined });
                    }}
                  />
                  {size}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      <PropertiesPanel job={job} />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 sm:col-span-2">
        <p className="text-xs text-slate-500">Options apply to {labelForMime(target)} output.</p>
        {jobCount > 1 && (
          <button
            type="button"
            className="btn-outline"
            onClick={() => applyOptionsToAll(job.id)}
            data-testid="apply-to-all"
          >
            Apply these options to all files
          </button>
        )}
      </div>
    </div>
  );
}
