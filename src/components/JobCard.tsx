import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId, useState } from 'react';
import { formatBytes } from '../core/errors';
import { formatForMime, labelForMime } from '../core/formats';
import { isExperimentalPair } from '../core/planner';
import { cancelJob, registry, runJob, selectTarget } from '../core/run';
import type { ConvertPhase, MimeType } from '../core/types';
import { useJobs, type Job, type JobStatus } from '../store/jobs';
import { AutoHeight } from './AutoHeight';
import { HELP } from './help';
import { InfoTip } from './InfoTip';
import { OptionsDrawer } from './OptionsDrawer';
import { formatSeconds, summarizeOptions } from './optionsSummary';

/** Phase labels so long conversions never read as a hang (handoff §9). */
const PHASE_LABELS: Record<ConvertPhase, string> = {
  loading: 'Loading converter…',
  decoding: 'Reading…',
  converting: 'Converting…',
  encoding: 'Encoding…',
  muxing: 'Copying streams…',
  finalizing: 'Finishing…',
};

const STATUS: Record<JobStatus, { label: string; className: string }> = {
  detecting: { label: 'Detecting', className: 'border-slate-700 text-slate-400' },
  ready: { label: 'Ready', className: 'border-slate-700 text-slate-300' },
  unsupported: { label: 'Unsupported', className: 'border-amber-400/30 text-amber-200' },
  queued: { label: 'Queued', className: 'border-sky-400/30 text-sky-200' },
  running: { label: 'Converting', className: 'border-sky-400/30 bg-sky-400/10 text-sky-200' },
  done: { label: 'Done', className: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' },
  failed: { label: 'Failed', className: 'border-rose-400/30 bg-rose-400/10 text-rose-200' },
  cancelled: { label: 'Cancelled', className: 'border-slate-700 text-slate-400' },
};

/* Object URLs are memoised per blob so render stays idempotent; revoked when the card unmounts. */
const objectUrls = new WeakMap<Blob, string>();
function objectUrlFor(blob: Blob): string {
  let url = objectUrls.get(blob);
  if (!url) {
    url = URL.createObjectURL(blob);
    objectUrls.set(blob, url);
  }
  return url;
}

function describeDetection(job: Job): string {
  if (job.parts) {
    const kinds = [...new Set(job.parts.map((part) => labelForMime(part.mime)))];
    return `Image sequence (${kinds.join(', ')})`;
  }
  const detection = job.detection;
  if (!detection) return job.status === 'detecting' ? 'detecting…' : 'unrecognized type';
  if (!detection.mime) return 'unrecognized type';
  const label = labelForMime(detection.mime);
  if (detection.extensionMismatch && detection.claimedMime) {
    return `${label} (named like ${labelForMime(detection.claimedMime)}, but the bytes say ${label})`;
  }
  return detection.source === 'extension' ? `${label} (guessed from the file name)` : label;
}

function FileGlyph({ mime }: { mime: MimeType | null | undefined }) {
  const category = mime ? formatForMime(mime)?.category : undefined;
  const common = 'size-5';
  return (
    <span
      className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-800/80 text-slate-300"
      aria-hidden="true"
    >
      {category === 'image' && (
        <svg
          viewBox="0 0 24 24"
          className={common}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <circle cx="9" cy="10" r="1.5" />
          <path strokeLinecap="round" strokeLinejoin="round" d="m21 16-5-5-8 8" />
        </svg>
      )}
      {category === 'audio' && (
        <svg
          viewBox="0 0 24 24"
          className={common}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 18V6l11-2v12" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="17" cy="16" r="3" />
        </svg>
      )}
      {category === 'video' && (
        <svg
          viewBox="0 0 24 24"
          className={common}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <rect x="3" y="6" width="13" height="12" rx="2" />
          <path strokeLinecap="round" strokeLinejoin="round" d="m16 10 5-3v10l-5-3" />
        </svg>
      )}
      {!category && (
        <svg
          viewBox="0 0 24 24"
          className={common}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"
          />
          <path strokeLinecap="round" strokeLinejoin="round" d="M14 3v5h5" />
        </svg>
      )}
    </span>
  );
}

export function JobCard({ job }: { job: Job }) {
  const removeJob = useJobs((state) => state.removeJob);
  const [showOptions, setShowOptions] = useState(false);
  const drawerId = useId();

  const resultBlob = job.result?.blob ?? null;
  const resultUrl = resultBlob ? objectUrlFor(resultBlob) : null;
  useEffect(() => {
    if (!resultBlob) return undefined;
    return () => {
      const url = objectUrls.get(resultBlob);
      if (url) {
        URL.revokeObjectURL(url);
        objectUrls.delete(resultBlob);
      }
    };
  }, [resultBlob]);

  const busy = job.status === 'running' || job.status === 'queued';
  const sizeDelta =
    job.result && job.file.size > 0
      ? ((job.result.blob.size - job.file.size) / job.file.size) * 100
      : null;
  const ratio = job.progress?.ratio;
  const indeterminate = ratio === undefined || Number.isNaN(ratio);
  const percent = indeterminate ? 0 : Math.round(Math.min(1, Math.max(0, ratio)) * 100);
  const summary = summarizeOptions(job);
  const handlerLabel = job.handlerId ? registry.get(job.handlerId)?.label : undefined;
  const resultKind = job.result?.mime.split('/')[0];
  const status = STATUS[job.status];
  const phaseLabel =
    job.status === 'queued'
      ? 'Waiting for a worker…'
      : PHASE_LABELS[job.progress?.phase ?? 'loading'];

  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      className="card p-4 sm:p-5"
      data-testid="job-card"
      data-status={job.status}
      data-handler={job.handlerId ?? ''}
    >
      <AutoHeight>
        <div className="flex items-start gap-3">
          <FileGlyph mime={job.detection?.mime} />
          <div className="min-w-0 flex-1">
            <p
              className="truncate font-medium"
              title={job.parts ? job.parts.map((part) => part.file.name).join('\n') : job.file.name}
              data-testid="job-title"
            >
              {job.parts
                ? `${job.parts.length} images: ${job.parts[0]!.file.name} … ${job.parts[job.parts.length - 1]!.file.name}`
                : job.file.name}
            </p>
            <p className="text-xs text-slate-400">
              {formatBytes(
                job.parts ? job.parts.reduce((sum, part) => sum + part.file.size, 0) : job.file.size
              )}{' '}
              · {describeDetection(job)}
            </p>
          </div>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={job.status}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.15 }}
              className={`pill ${status.className}`}
              data-testid="status-pill"
            >
              {job.status === 'running' && (
                <span
                  className="size-1.5 animate-pulse rounded-full bg-sky-300"
                  aria-hidden="true"
                />
              )}
              {status.label}
            </motion.span>
          </AnimatePresence>
          <button
            type="button"
            onClick={() => removeJob(job.id)}
            className="btn-icon -mt-1 -mr-1"
            aria-label={`Remove ${job.file.name}`}
          >
            <svg
              viewBox="0 0 20 20"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path strokeLinecap="round" d="m5 5 10 10M15 5 5 15" />
            </svg>
          </button>
        </div>

        {job.status === 'unsupported' && (
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="mt-3 rounded-lg border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-sm text-amber-100"
          >
            {job.detection?.rawMime
              ? `Detected ${job.detection.rawMime}, which is not supported yet.`
              : 'Could not recognize this file type.'}
          </motion.p>
        )}

        {job.targets.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <label className="text-sm text-slate-300" htmlFor={`target-${job.id}`}>
              Convert to
            </label>
            <select
              id={`target-${job.id}`}
              data-testid="target-select"
              value={job.target ?? ''}
              onChange={(event) => selectTarget(job.id, event.target.value as MimeType)}
              disabled={busy}
              className="field w-auto min-w-36"
            >
              {job.targets.map((target) => (
                <option key={target} value={target}>
                  {labelForMime(target)}
                  {job.detection?.mime &&
                  isExperimentalPair(
                    registry,
                    { input: job.detection.mime, output: target },
                    { kind: job.parts ? 'sequence' : 'file' }
                  )
                    ? ' · experimental'
                    : ''}
                </option>
              ))}
            </select>
            {job.target &&
              job.detection?.mime &&
              isExperimentalPair(
                registry,
                { input: job.detection.mime, output: job.target },
                { kind: job.parts ? 'sequence' : 'file' }
              ) && (
                <InfoTip
                  text={HELP.targetExperimental}
                  label="About this experimental conversion"
                  testId="info-target"
                />
              )}
            <button
              type="button"
              data-testid="convert-button"
              onClick={() => void runJob(job.id)}
              disabled={!job.target || busy}
              className="btn-primary"
            >
              {job.status === 'done' || job.status === 'failed' || job.status === 'cancelled'
                ? 'Convert again'
                : 'Convert'}
            </button>
            <AnimatePresence initial={false}>
              {busy && (
                <motion.button
                  key="cancel"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.15 }}
                  type="button"
                  data-testid="cancel-button"
                  onClick={() => cancelJob(job.id)}
                  className="btn-outline"
                >
                  Cancel
                </motion.button>
              )}
            </AnimatePresence>
            <button
              type="button"
              data-testid="options-toggle"
              onClick={() => setShowOptions((v) => !v)}
              className="btn-ghost"
              aria-expanded={showOptions}
              aria-controls={drawerId}
            >
              {showOptions ? 'Hide options' : 'Options'}
            </button>
            {!showOptions && summary && (
              <span className="text-xs text-slate-400" data-testid="options-summary">
                {summary}
              </span>
            )}
          </div>
        )}

        <AnimatePresence initial={false}>
          {showOptions && job.targets.length > 0 && (
            <motion.div
              key="drawer"
              id={drawerId}
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{
                height: { duration: 0.28, ease: [0.22, 1, 0.36, 1] },
                opacity: { duration: 0.2 },
              }}
              className="overflow-hidden"
            >
              <OptionsDrawer job={job} />
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence initial={false}>
          {busy && (
            <motion.div
              key="progress"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="overflow-hidden"
            >
              <div className="mt-4">
                <p className="flex justify-between text-xs text-slate-400">
                  <span>
                    {phaseLabel}
                    {handlerLabel && job.status === 'running' ? ` · ${handlerLabel}` : ''}
                  </span>
                  {!indeterminate && <span className="tabular-nums">{percent}%</span>}
                </p>
                <div
                  className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
                  role="progressbar"
                  aria-label={phaseLabel}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  {...(indeterminate ? {} : { 'aria-valuenow': percent })}
                >
                  {indeterminate ? (
                    <div className="progress-indeterminate h-full w-1/3 rounded-full bg-sky-400" />
                  ) : (
                    <motion.div
                      className="h-full rounded-full bg-sky-400"
                      animate={{ width: `${percent}%` }}
                      transition={{ ease: 'easeOut', duration: 0.25 }}
                    />
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {job.status === 'cancelled' && (
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="mt-3 text-sm text-slate-400"
          >
            Cancelled. Nothing was written.
          </motion.p>
        )}

        {job.status === 'failed' && job.error && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="mt-4 rounded-xl border border-rose-400/20 bg-rose-950/40 p-3 text-sm"
            data-testid="job-error"
            role="alert"
          >
            <p className="text-rose-100">{job.error.message}</p>
            {job.error.detail && (
              <details className="mt-1.5">
                <summary className="cursor-pointer text-xs text-rose-300/80 select-none">
                  Technical detail
                </summary>
                <pre className="mt-1 max-h-40 overflow-auto font-mono text-xs whitespace-pre-wrap text-rose-300/70">
                  {job.error.detail}
                </pre>
              </details>
            )}
          </motion.div>
        )}

        {job.status === 'done' && job.result && resultUrl && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-4 flex flex-col gap-3 rounded-xl border border-slate-800/80 bg-slate-950/50 p-3 sm:flex-row sm:items-center sm:gap-4"
            data-testid="job-result"
          >
            {resultKind === 'image' && (
              <img
                src={resultUrl}
                alt=""
                className="size-16 shrink-0 rounded-lg bg-slate-800 object-cover"
              />
            )}
            {resultKind === 'video' && (
              <video
                src={resultUrl}
                controls
                preload="metadata"
                className="h-24 max-w-full shrink-0 rounded-lg bg-slate-800 sm:max-w-44"
                data-testid="result-video"
              />
            )}
            {resultKind === 'audio' && (
              <audio
                src={resultUrl}
                controls
                preload="metadata"
                className="h-10 w-full max-w-64 shrink-0"
              />
            )}
            <div className="min-w-0 flex-1 text-sm">
              <p className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="font-medium">{labelForMime(job.result.mime)}</span>
                <span className="text-slate-300">{formatBytes(job.result.blob.size)}</span>
                {sizeDelta !== null && (
                  <span
                    className={`tabular-nums ${sizeDelta <= 0 ? 'text-emerald-300' : 'text-amber-300'}`}
                  >
                    ({sizeDelta > 0 ? '+' : ''}
                    {sizeDelta.toFixed(0)}%)
                  </span>
                )}
                {job.result.dimensions && (
                  <span className="text-slate-400" data-testid="result-dimensions">
                    · {job.result.dimensions.width}×{job.result.dimensions.height}
                  </span>
                )}
                {job.result.duration !== undefined && (
                  <span className="text-slate-400" data-testid="result-duration">
                    · {formatSeconds(job.result.duration)}
                  </span>
                )}
              </p>
              {handlerLabel && <p className="text-xs text-slate-500">{handlerLabel}</p>}
              {job.result.warnings.length > 0 && (
                <ul className="mt-1.5 flex flex-col gap-1">
                  {job.result.warnings.map((warning) => (
                    <li
                      key={warning}
                      className="flex gap-1.5 text-xs text-amber-200/90"
                      data-testid="result-warning"
                    >
                      <span aria-hidden="true">⚠</span>
                      <span>{warning}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <a
              href={resultUrl}
              download={job.result.name}
              className="btn-primary self-start sm:self-center"
              data-testid="download-link"
            >
              Download
            </a>
          </motion.div>
        )}
      </AutoHeight>
    </motion.li>
  );
}
