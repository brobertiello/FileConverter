import { labelForMime } from '../core/formats';
import type { ConvertOptions, EncodeEffort, ResizeOptions } from '../core/types';
import { DEFAULT_AVIF_QUALITY } from '../handlers/image/shared/encoders/avif';
import { DEFAULT_ICO_SIZES, ICO_SIZE_CHOICES } from '../handlers/image/shared/encoders/ico';
import { DEFAULT_JPEG_QUALITY } from '../handlers/image/shared/encoders/jpeg';
import { DEFAULT_WEBP_QUALITY } from '../handlers/image/shared/encoders/webp';
import { useJobs, type Job } from '../store/jobs';
import { LOSSY_TARGETS, compact, resizeMode, type ResizeMode } from './optionsSummary';

const LOSSLESS_CAPABLE: ReadonlySet<string> = new Set(['image/webp', 'image/avif']);
const EFFORT_CAPABLE: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
]);
const NEEDS_BACKGROUND: ReadonlySet<string> = new Set(['image/jpeg', 'image/bmp', 'image/gif']);
const METADATA_CAPABLE: ReadonlySet<string> = new Set(['image/jpeg', 'image/png', 'image/webp']);

const DEFAULT_QUALITY: Record<string, number> = {
  'image/jpeg': DEFAULT_JPEG_QUALITY,
  'image/webp': DEFAULT_WEBP_QUALITY,
  'image/avif': DEFAULT_AVIF_QUALITY,
};

type OptionsPatch = { [K in keyof ConvertOptions]?: ConvertOptions[K] | undefined };
type ResizePatch = { [K in keyof ResizeOptions]?: ResizeOptions[K] | undefined };

const inputClass =
  'rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-100';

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

  const quality = Math.round((options.quality ?? DEFAULT_QUALITY[target] ?? 0.8) * 100);
  const mode: ResizeMode = resizeMode(options);
  const idFor = (name: string) => `${job.id}-${name}`;
  const numberOrUndefined = (value: string) => (value ? Number(value) : undefined);

  return (
    <div
      className="mt-3 grid gap-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-sm sm:grid-cols-2"
      data-testid="options-drawer"
    >
      {LOSSY_TARGETS.has(target) && (
        <label className="flex flex-col gap-1">
          <span className="flex justify-between text-slate-300">
            <span>Quality</span>
            <span className="tabular-nums text-slate-400">
              {options.lossless ? 'lossless' : quality}
            </span>
          </span>
          <input
            type="range"
            min={1}
            max={100}
            value={quality}
            disabled={options.lossless === true}
            data-testid="quality-slider"
            onChange={(e) => set({ quality: Number(e.target.value) / 100 })}
          />
        </label>
      )}

      {LOSSLESS_CAPABLE.has(target) && (
        <label className="flex items-center gap-2 text-slate-300">
          <input
            type="checkbox"
            checked={options.lossless === true}
            onChange={(e) => set({ lossless: e.target.checked ? true : undefined })}
          />
          Lossless
        </label>
      )}

      {EFFORT_CAPABLE.has(target) && (
        <label className="flex flex-col gap-1 text-slate-300">
          <span>Effort</span>
          <select
            className={inputClass}
            value={options.effort ?? 'balanced'}
            onChange={(e) => set({ effort: e.target.value as EncodeEffort })}
          >
            <option value="fast">Fast (bigger file)</option>
            <option value="balanced">Balanced</option>
            <option value="slow">Thorough (smaller file, slower)</option>
          </select>
        </label>
      )}

      {input === 'image/svg+xml' ? (
        <label className="flex flex-col gap-1 text-slate-300">
          <span>Render width (px)</span>
          <input
            type="number"
            min={1}
            max={16384}
            className={inputClass}
            placeholder="from the SVG"
            data-testid="raster-width"
            value={options.rasterWidth ?? ''}
            onChange={(e) => set({ rasterWidth: numberOrUndefined(e.target.value) })}
          />
        </label>
      ) : (
        <div className="flex flex-col gap-1 text-slate-300">
          <label htmlFor={idFor('resize')}>Resize</label>
          <select
            id={idFor('resize')}
            className={inputClass}
            value={mode}
            data-testid="resize-mode"
            onChange={(e) => {
              const next = e.target.value as ResizeMode;
              if (next === 'none') setResize(undefined);
              else if (next === 'scale') setResize({ scale: 0.5 });
              else setResize({ maxWidth: 1920, maxHeight: 1920 });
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
                className={`${inputClass} w-24`}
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
                className={`${inputClass} w-24`}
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
                className={`${inputClass} w-24`}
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

      {NEEDS_BACKGROUND.has(target) && (
        <label className="flex flex-col gap-1 text-slate-300">
          <span>Background for transparent areas</span>
          <span className="flex items-center gap-2">
            <input
              type="color"
              value={options.background ?? '#ffffff'}
              onChange={(e) => set({ background: e.target.value })}
            />
            <span className="font-mono text-xs text-slate-400">
              {options.background ?? '#ffffff'}
            </span>
          </span>
        </label>
      )}

      {METADATA_CAPABLE.has(target) && (
        <div className="flex flex-col gap-1 text-slate-300">
          <label htmlFor={idFor('metadata')}>Metadata</label>
          <select
            id={idFor('metadata')}
            className={inputClass}
            data-testid="metadata-select"
            disabled={stripAll}
            value={stripAll ? 'strip' : (options.metadata ?? 'strip')}
            onChange={(e) =>
              set({ metadata: e.target.value === 'keep' ? 'keep' : undefined, keepGps: undefined })
            }
          >
            <option value="strip">Strip everything (default)</option>
            <option value="keep">Keep camera and date info, remove location</option>
          </select>
          {stripAll && (
            <span className="text-xs text-slate-500">
              Overridden by the privacy switch in the header.
            </span>
          )}
          {!stripAll && options.metadata === 'keep' && (
            <label className="flex items-center gap-2 text-xs text-amber-200/90">
              <input
                type="checkbox"
                data-testid="keep-gps"
                checked={options.keepGps === true}
                onChange={(e) => set({ keepGps: e.target.checked ? true : undefined })}
              />
              Also keep GPS location
            </label>
          )}
        </div>
      )}

      {target === 'image/x-icon' && (
        <fieldset className="flex flex-col gap-1 text-slate-300 sm:col-span-2">
          <legend>Icon sizes</legend>
          <div className="flex flex-wrap gap-3">
            {ICO_SIZE_CHOICES.map((size) => {
              const chosen = options.icoSizes ?? DEFAULT_ICO_SIZES;
              return (
                <label key={size} className="flex items-center gap-1">
                  <input
                    type="checkbox"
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

      {jobCount > 1 && (
        <div className="sm:col-span-2">
          <button
            type="button"
            className="btn-ghost"
            onClick={() => applyOptionsToAll(job.id)}
            data-testid="apply-to-all"
          >
            Apply these options to all files
          </button>
        </div>
      )}
      <p className="text-xs text-slate-500 sm:col-span-2">
        Options apply to {labelForMime(target)} output.
      </p>
    </div>
  );
}
