import type { ReactNode } from 'react';
import { isGateOpen } from '../config/legal';
import { labelForMime } from '../core/formats';
import type {
  ConvertOptions,
  EncodeEffort,
  ResizeOptions,
  TrimOptions,
  VideoCodecChoice,
} from '../core/types';
import { DEFAULT_AVIF_QUALITY } from '../handlers/image/shared/encoders/avif';
import { DEFAULT_ICO_SIZES, ICO_SIZE_CHOICES } from '../handlers/image/shared/encoders/ico';
import { DEFAULT_JPEG_QUALITY } from '../handlers/image/shared/encoders/jpeg';
import { DEFAULT_WEBP_QUALITY } from '../handlers/image/shared/encoders/webp';
import { useJobs, type Job } from '../store/jobs';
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
const IMAGE_METADATA_CAPABLE: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const DEFAULT_QUALITY: Record<string, number> = {
  'image/jpeg': DEFAULT_JPEG_QUALITY,
  'image/webp': DEFAULT_WEBP_QUALITY,
  'image/avif': DEFAULT_AVIF_QUALITY,
};

type OptionsPatch = { [K in keyof ConvertOptions]?: ConvertOptions[K] | undefined };
type ResizePatch = { [K in keyof ResizeOptions]?: ResizeOptions[K] | undefined };
type TrimPatch = { [K in keyof TrimOptions]?: TrimOptions[K] | undefined };

/** A labelled control: the label text sits above the field. */
function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-slate-300">
      <span className="text-xs font-medium text-slate-400">{label}</span>
      {children}
    </label>
  );
}

function Check({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <label className="flex items-center gap-2 self-end py-1 text-slate-300">
      {children}
      <span>{label}</span>
    </label>
  );
}

function GroupLabel({ children }: { children: ReactNode }) {
  return <p className="section-label pt-1 sm:col-span-2">{children}</p>;
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs text-slate-500 sm:col-span-2">{children}</p>;
}

export function OptionsDrawer({ job }: { job: Job }) {
  const updateJob = useJobs((state) => state.updateJob);
  const applyOptionsToAll = useJobs((state) => state.applyOptionsToAll);
  const stripAll = useJobs((state) => state.settings.stripAllMetadata);
  const jobCount = useJobs((state) => state.jobs.length);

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
  const isGifFromVideo = target === 'image/gif' && isVideoInput;
  const isTimeBased = isVideoTarget || isAudioTarget || isGifFromVideo;
  const isImageTarget = !isVideoTarget && !isAudioTarget && !isGifFromVideo;
  const quality = Math.round((options.quality ?? DEFAULT_QUALITY[target] ?? 0.7) * 100);
  const mode: ResizeMode = resizeMode(options);
  const idFor = (name: string) => `${job.id}-${name}`;
  const numberOrUndefined = (value: string) => (value ? Number(value) : undefined);
  const reencode = forcesReencode(options);
  const codecChoices = (VIDEO_CODEC_CHOICES[target] ?? []).filter((c) => isGateOpen(c.gate));
  const showResize = input !== 'image/svg+xml' && !isAudioTarget && (!isVideoTarget || reencode);
  const showMetadata = IMAGE_METADATA_CAPABLE.has(target) || isVideoTarget || isAudioTarget;

  return (
    <div
      className="mt-3 grid gap-x-4 gap-y-3 rounded-xl border border-slate-800/80 bg-slate-950/60 p-4 text-sm sm:grid-cols-2"
      data-testid="options-drawer"
    >
      {isVideoTarget && (
        <>
          <GroupLabel>Video</GroupLabel>
          <Field label="Video codec">
            <select
              className="field"
              data-testid="video-codec"
              value={options.videoCodec ?? ''}
              onChange={(e) =>
                set({ videoCodec: (e.target.value || undefined) as VideoCodecChoice | undefined })
              }
            >
              <option value="">Keep the source codec when {labelForMime(target)} allows it</option>
              {codecChoices.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Check label="Re-encode video (choose quality, size, frame rate)">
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
              <Field label="Bitrate override (kbps, optional)">
                <input
                  type="number"
                  min={50}
                  className="field"
                  placeholder="from quality"
                  value={options.videoBitrateKbps ?? ''}
                  onChange={(e) => set({ videoBitrateKbps: numberOrUndefined(e.target.value) })}
                />
              </Field>
              <Field label="Frame rate cap (fps, optional)">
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
            </>
          )}
          <Note>
            With everything left as is, the audio and video streams are copied without re-encoding
            whenever {labelForMime(target)} can hold them: fast and lossless.
          </Note>
        </>
      )}

      {isAudioTarget && (
        <>
          <GroupLabel>Audio</GroupLabel>
          {LOSSY_AUDIO_TARGETS.has(target) && (
            <Field label="Bitrate">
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
            <Field label="Sample format">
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
          <Field label="Sample rate">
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
          <GroupLabel>GIF</GroupLabel>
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
          <span className="text-xs font-medium text-slate-400">Trim (seconds)</span>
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

      {isImageTarget && <GroupLabel>Image</GroupLabel>}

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
        <Check label="Lossless">
          <input
            type="checkbox"
            className="checkbox"
            checked={options.lossless === true}
            onChange={(e) => set({ lossless: e.target.checked ? true : undefined })}
          />
        </Check>
      )}

      {EFFORT_CAPABLE.has(target) && (
        <Field label="Effort">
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
        <Field label="Render width (px)">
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
          <label htmlFor={idFor('resize')} className="text-xs font-medium text-slate-400">
            Resize
          </label>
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

      {NEEDS_BACKGROUND.has(target) && !isGifFromVideo && (
        <Field label="Background for transparent areas">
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
          <legend className="text-xs font-medium text-slate-400">Icon sizes</legend>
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

      {showMetadata && (
        <>
          <GroupLabel>Metadata</GroupLabel>
          <div className="flex flex-col gap-1 text-slate-300">
            <label htmlFor={idFor('metadata')} className="text-xs font-medium text-slate-400">
              What to keep
            </label>
            {isAudioTarget ? (
              <select
                id={idFor('metadata')}
                className="field"
                data-testid="metadata-select"
                disabled={stripAll}
                value={stripAll ? 'strip' : (options.metadata ?? 'keep')}
                onChange={(e) =>
                  set({ metadata: e.target.value === 'strip' ? 'strip' : undefined })
                }
              >
                <option value="keep">Keep tags and artwork (default)</option>
                <option value="strip">Strip everything</option>
              </select>
            ) : (
              <select
                id={idFor('metadata')}
                className="field"
                data-testid="metadata-select"
                disabled={stripAll}
                value={stripAll ? 'strip' : (options.metadata ?? 'strip')}
                onChange={(e) =>
                  set({
                    metadata: e.target.value === 'keep' ? 'keep' : undefined,
                    keepGps: undefined,
                  })
                }
              >
                <option value="strip">Strip everything (default)</option>
                <option value="keep">
                  {isVideoTarget
                    ? 'Keep container tags (title, artist, comments)'
                    : 'Keep camera and date info, remove location'}
                </option>
              </select>
            )}
            {stripAll && (
              <span className="text-xs text-slate-500">
                Overridden by the privacy switch in the header.
              </span>
            )}
          </div>
          {!stripAll && !isVideoTarget && !isAudioTarget && options.metadata === 'keep' && (
            <Check label={<span className="text-amber-200/90">Also keep GPS location</span>}>
              <input
                type="checkbox"
                className="checkbox"
                data-testid="keep-gps"
                checked={options.keepGps === true}
                onChange={(e) => set({ keepGps: e.target.checked ? true : undefined })}
              />
            </Check>
          )}
        </>
      )}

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
