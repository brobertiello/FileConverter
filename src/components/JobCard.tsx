import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { formatBytes } from '../core/errors';
import { labelForMime } from '../core/formats';
import { cancelJob, registry, runJob, selectTarget } from '../core/run';
import type { ConvertPhase, MimeType } from '../core/types';
import { useJobs, type Job } from '../store/jobs';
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
  const detection = job.detection;
  if (!detection) return job.status === 'detecting' ? 'detecting…' : 'unrecognized type';
  if (!detection.mime) return 'unrecognized type';
  const label = labelForMime(detection.mime);
  if (detection.extensionMismatch && detection.claimedMime) {
    return `${label} (named like ${labelForMime(detection.claimedMime)}, but the bytes say ${label})`;
  }
  return detection.source === 'extension' ? `${label} (guessed from the file name)` : label;
}

export function JobCard({ job }: { job: Job }) {
  const removeJob = useJobs((state) => state.removeJob);
  const [showOptions, setShowOptions] = useState(false);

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
  const summary = summarizeOptions(job);
  const handlerLabel = job.handlerId ? registry.get(job.handlerId)?.label : undefined;
  const resultKind = job.result?.mime.split('/')[0];

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      className="rounded-xl border border-slate-800 bg-slate-900/60 p-4"
      data-testid="job-card"
      data-status={job.status}
      data-handler={job.handlerId ?? ''}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate font-medium" title={job.file.name}>
            {job.file.name}
          </p>
          <p className="text-xs text-slate-400">
            {formatBytes(job.file.size)} · {describeDetection(job)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => removeJob(job.id)}
          className="btn-ghost"
          aria-label={`Remove ${job.file.name}`}
        >
          ×
        </button>
      </div>

      {job.status === 'unsupported' && (
        <p className="mt-3 text-sm text-amber-300">
          {job.detection?.rawMime
            ? `Detected ${job.detection.rawMime}, which is not supported yet.`
            : 'Could not recognize this file type.'}
        </p>
      )}

      {job.targets.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="text-sm text-slate-300" htmlFor={`target-${job.id}`}>
            Convert to
          </label>
          <select
            id={`target-${job.id}`}
            data-testid="target-select"
            value={job.target ?? ''}
            onChange={(event) => selectTarget(job.id, event.target.value as MimeType)}
            disabled={busy}
            className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-sm"
          >
            {job.targets.map((target) => (
              <option key={target} value={target}>
                {labelForMime(target)}
              </option>
            ))}
          </select>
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
          {busy && (
            <button
              type="button"
              data-testid="cancel-button"
              onClick={() => cancelJob(job.id)}
              className="btn-ghost"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            data-testid="options-toggle"
            onClick={() => setShowOptions((v) => !v)}
            className="btn-ghost"
            aria-expanded={showOptions}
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

      {showOptions && job.targets.length > 0 && <OptionsDrawer job={job} />}

      {busy && (
        <div className="mt-3">
          <p className="text-xs text-slate-400">
            {job.status === 'queued'
              ? 'Waiting for a worker…'
              : PHASE_LABELS[job.progress?.phase ?? 'loading']}
            {handlerLabel && job.status === 'running' ? ` · ${handlerLabel}` : ''}
          </p>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            {indeterminate ? (
              <div className="progress-indeterminate h-full w-1/3 rounded-full bg-sky-400" />
            ) : (
              <motion.div
                className="h-full bg-sky-400"
                animate={{ width: `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%` }}
                transition={{ ease: 'easeOut', duration: 0.25 }}
              />
            )}
          </div>
        </div>
      )}

      {job.status === 'cancelled' && <p className="mt-3 text-sm text-slate-400">Cancelled.</p>}

      {job.status === 'failed' && job.error && (
        <div
          className="mt-3 rounded-md border border-rose-900/60 bg-rose-950/40 p-3 text-sm"
          data-testid="job-error"
        >
          <p className="text-rose-200">{job.error.message}</p>
          {job.error.detail && (
            <p className="mt-1 font-mono text-xs text-rose-300/70">{job.error.detail}</p>
          )}
        </div>
      )}

      {job.status === 'done' && job.result && resultUrl && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="mt-3 flex items-center gap-4"
          data-testid="job-result"
        >
          {resultKind === 'image' && (
            <img src={resultUrl} alt="" className="size-14 rounded-md bg-slate-800 object-cover" />
          )}
          {resultKind === 'video' && (
            <video
              src={resultUrl}
              controls
              preload="metadata"
              className="h-24 max-w-40 rounded-md bg-slate-800"
              data-testid="result-video"
            />
          )}
          {resultKind === 'audio' && (
            <audio src={resultUrl} controls preload="metadata" className="h-10 max-w-60" />
          )}
          <div className="min-w-0 flex-1 text-sm">
            <p>
              {labelForMime(job.result.mime)} · {formatBytes(job.result.blob.size)}
              {sizeDelta !== null && (
                <span className={sizeDelta <= 0 ? 'text-emerald-300' : 'text-amber-300'}>
                  {' '}
                  ({sizeDelta > 0 ? '+' : ''}
                  {sizeDelta.toFixed(0)}%)
                </span>
              )}
              {job.result.dimensions && (
                <span className="text-slate-400" data-testid="result-dimensions">
                  {' '}
                  · {job.result.dimensions.width}×{job.result.dimensions.height}
                </span>
              )}
              {job.result.duration !== undefined && (
                <span className="text-slate-400" data-testid="result-duration">
                  {' '}
                  · {formatSeconds(job.result.duration)}
                </span>
              )}
            </p>
            {handlerLabel && <p className="text-xs text-slate-500">{handlerLabel}</p>}
            {job.result.warnings.map((warning) => (
              <p key={warning} className="text-xs text-amber-300/90" data-testid="result-warning">
                {warning}
              </p>
            ))}
          </div>
          <a
            href={resultUrl}
            download={job.result.name}
            className="btn-primary"
            data-testid="download-link"
          >
            Download
          </a>
        </motion.div>
      )}
    </motion.li>
  );
}
