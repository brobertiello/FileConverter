import { AnimatePresence, motion } from 'motion/react';
import { labelForMime } from '../core/formats';
import { savedName } from '../core/naming';
import { isExperimentalPair } from '../core/planner';
import { cancelJob, registry, runJob, selectTarget } from '../core/run';
import type { MimeType } from '../core/types';
import { useJobs, type Job } from '../store/jobs';
import { AutoHeight } from './AutoHeight';
import { ConfirmButton } from './ConfirmButton';
import { HELP } from './help';
import { PropertyGlyph } from './icons';
import { InfoTip } from './InfoTip';
import {
  describeDetection,
  describeFacts,
  formatBytes,
  formatDelta,
  handlerLabel,
  isBusy,
  jobSize,
  jobTitle,
  phaseLabel,
  progressOf,
  sizeDelta,
  statusPill,
  unsupportedMessage,
} from './jobStatus';
import { NameField } from './NameField';
import { OptionsDrawer } from './OptionsDrawer';
import { formatSeconds } from './optionsSummary';
import { PlanChecks } from './PlanChecks';
import { PropertiesPanel } from './PropertiesPanel';
import { Select } from './Select';
import { SourcePreview } from './SourcePreview';
import { useTargetGroups } from './TargetOptions';
import { Thumb } from './Thumb';
import { usePreflight } from './usePreflight';
import { useResultUrl } from './useResultUrl';

const reveal = {
  initial: { opacity: 0, y: 4 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0 },
  transition: { duration: 0.2, ease: 'easeOut' as const },
};

function Label({ children }: { children: React.ReactNode }) {
  return <p className="section-label">{children}</p>;
}

/**
 * One file in full: the file itself (a picture, a player), what it is, what it becomes and
 * how, what the checks found before running, the options, what the result will keep, and,
 * once it has run, the result itself. Lives in the side panel on wide screens and in a bottom
 * sheet on small ones; `onClose` is only given in the sheet.
 */
export function Inspector({ job, onClose }: { job: Job; onClose?: () => void }) {
  const removeJob = useJobs((state) => state.removeJob);
  const applyOptionsToAll = useJobs((state) => state.applyOptionsToAll);
  const jobCount = useJobs((state) => state.jobs.length);
  const resultUrl = useResultUrl(job);
  const preflight = usePreflight(job);
  const groups = useTargetGroups(job);

  const busy = isBusy(job);
  const title = jobTitle(job);
  const pill = statusPill(job, preflight);
  const blocked = job.status === 'ready' && (preflight?.blocked ?? false);
  const block = blocked ? preflight?.items.find((item) => item.level === 'block') : undefined;
  const showPlan = preflight !== null && job.target !== null && !busy && job.status !== 'done';
  const engine = handlerLabel(job);
  const facts = describeFacts(job);
  const { indeterminate, percent } = progressOf(job);
  const delta = sizeDelta(job);
  const resultKind = job.result?.mime.split('/')[0];
  const fileName = job.result ? (savedName(job) ?? job.result.name) : '';
  const kind = job.parts ? 'sequence' : 'file';
  const experimentalPair =
    job.target !== null &&
    job.detection?.mime !== undefined &&
    job.detection.mime !== null &&
    isExperimentalPair(registry, { input: job.detection.mime, output: job.target }, { kind });
  const hasTargets = job.targets.length > 0;

  return (
    <div
      className="flex flex-col"
      data-testid="inspector"
      data-job={job.id}
      data-status={job.status}
    >
      <div className="sticky top-0 z-10 flex flex-col gap-3 border-b border-line bg-panel px-4 py-4 sm:px-5">
        <div className="flex items-center gap-2.5">
          <Thumb job={job} className="size-9 rounded-[9px]" glyphClassName="size-[1.125rem]" />
          <div className="min-w-0 flex-1">
            <p
              className="truncate font-semibold text-slate-100"
              title={job.parts ? job.parts.map((part) => part.file.name).join('\n') : job.file.name}
              data-testid="inspector-title"
            >
              {title}
            </p>
            <p className="truncate text-xs text-slate-400">
              {formatBytes(jobSize(job))} · {describeDetection(job)}
              {facts && <span className="text-slate-500"> · {facts}</span>}
            </p>
          </div>
          {(job.status !== 'ready' || pill.level !== null) && (
            <span
              className={`pill shrink-0 ${pill.className}`}
              data-testid="inspector-status"
              data-preflight={pill.level ?? ''}
            >
              {job.status === 'running' && (
                <span
                  className="size-1.5 animate-pulse rounded-full bg-sky-300"
                  aria-hidden="true"
                />
              )}
              {pill.level === 'warn' && <span aria-hidden="true">⚠</span>}
              {pill.label}
            </span>
          )}
          {onClose && (
            <button
              type="button"
              className="btn-icon -mr-2 shrink-0"
              onClick={onClose}
              aria-label="Close"
              data-testid="inspector-close"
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
          )}
        </div>

        {hasTargets && (
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <Select
              testId="inspector-target"
              label="Convert to"
              prefix="To"
              value={job.target ?? ''}
              onChange={(value) => selectTarget(job.id, value as MimeType)}
              groups={groups}
              layout="tabs"
              disabled={busy}
              triggerHint
              menuWidth={320}
              className="py-2 font-semibold"
            />
            <div className="flex items-center gap-1.5">
              {experimentalPair && (
                <InfoTip
                  text={HELP.targetExperimental}
                  label="About this experimental conversion"
                  testId="info-target"
                />
              )}
              {busy ? (
                <button
                  type="button"
                  data-testid="cancel-button"
                  onClick={() => cancelJob(job.id)}
                  className="btn-outline"
                >
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="convert-button"
                  onClick={() => void runJob(job.id)}
                  disabled={!job.target || blocked}
                  title={block?.text}
                  className={job.status === 'done' ? 'btn-outline' : 'btn-primary'}
                >
                  {job.status === 'done' || job.status === 'failed' || job.status === 'cancelled'
                    ? 'Convert again'
                    : 'Convert'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-4 px-4 py-4 sm:px-5">
        {job.status === 'detecting' && (
          <p className="text-sm text-slate-500" aria-busy="true">
            Reading the file…
          </p>
        )}

        <SourcePreview job={job} />

        {hasTargets && job.target && <NameField job={job} />}

        {job.status === 'unsupported' && (
          <motion.div
            {...reveal}
            className="rounded-[10px] border border-amber-400/20 bg-warnbg px-3.5 py-3 text-sm"
            role="status"
          >
            <p className="font-semibold text-amber-100">{unsupportedMessage(job)}</p>
            <p className="mt-1 text-xs text-slate-400">
              Only images, audio and video can be converted here. The Formats tab in the help lists
              every format this page reads.
            </p>
          </motion.div>
        )}

        <AutoHeight>
          <AnimatePresence initial={false}>
            {showPlan && preflight && (
              <motion.div key="plan" {...reveal} className="pb-4">
                <PlanChecks preflight={preflight} />
              </motion.div>
            )}

            {busy && (
              <motion.div key="progress" {...reveal} className="flex flex-col gap-2 pb-4">
                <p className="flex justify-between text-xs">
                  <span className="font-semibold text-sky-300">
                    {phaseLabel(job)}
                    {engine && job.status === 'running' && (
                      <span className="font-normal text-slate-500"> · {engine}</span>
                    )}
                  </span>
                  {!indeterminate && (
                    <span className="tabular-nums text-slate-400">{percent} %</span>
                  )}
                </p>
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-line"
                  role="progressbar"
                  aria-label={phaseLabel(job)}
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
              </motion.div>
            )}

            {job.status === 'cancelled' && (
              <motion.p key="cancelled" {...reveal} className="pb-4 text-sm text-slate-400">
                Cancelled. Nothing was written.
              </motion.p>
            )}

            {job.status === 'failed' && job.error && (
              <motion.div
                key="error"
                {...reveal}
                className="mb-4 flex flex-col gap-2 rounded-[10px] border border-rose-400/20 bg-badbg p-3.5 text-sm"
                data-testid="job-error"
                role="alert"
              >
                <p className="flex gap-2 leading-snug font-semibold text-rose-100">
                  <svg
                    viewBox="0 0 24 24"
                    className="mt-0.5 size-4 shrink-0 text-rose-300"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 8v5m0 3h.01" />
                  </svg>
                  <span>{job.error.message}</span>
                </p>
                <p className="pl-6 text-xs text-slate-400">Nothing was written.</p>
                {job.error.detail && (
                  <details className="pl-6">
                    <summary className="cursor-pointer text-xs font-semibold text-slate-400 select-none hover:text-white">
                      Technical detail
                    </summary>
                    <pre className="mt-1.5 max-h-40 overflow-auto rounded-md bg-well px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-slate-500">
                      {job.error.detail}
                    </pre>
                  </details>
                )}
              </motion.div>
            )}

            {job.status === 'done' && job.result && resultUrl && (
              <motion.div
                key="result"
                {...reveal}
                className="mb-4 flex flex-col gap-3"
                data-testid="job-result"
              >
                <Label>Result</Label>
                {resultKind === 'image' && (
                  <img
                    src={resultUrl}
                    alt=""
                    className="max-h-56 w-full rounded-[10px] bg-well object-contain"
                  />
                )}
                {resultKind === 'video' && (
                  <video
                    src={resultUrl}
                    controls
                    preload="metadata"
                    className="aspect-video w-full rounded-[10px] bg-well"
                    data-testid="result-video"
                  />
                )}
                {resultKind === 'audio' && (
                  <audio src={resultUrl} controls preload="metadata" className="h-10 w-full" />
                )}
                <div>
                  <p className="text-[15px]">
                    <strong className="text-white">{labelForMime(job.result.mime)}</strong>{' '}
                    <span className="text-slate-200">{formatBytes(job.result.blob.size)}</span>
                    {delta !== null && (
                      <span
                        className={`ml-1 font-semibold tabular-nums ${delta <= 0 ? 'text-emerald-300' : 'text-amber-300'}`}
                      >
                        ({formatDelta(delta)})
                      </span>
                    )}
                    {job.result.dimensions && (
                      <span className="text-slate-500" data-testid="result-dimensions">
                        {' '}
                        · {job.result.dimensions.width}×{job.result.dimensions.height}
                      </span>
                    )}
                    {job.result.duration !== undefined && (
                      <span className="text-slate-500" data-testid="result-duration">
                        {' '}
                        · {formatSeconds(job.result.duration)}
                      </span>
                    )}
                  </p>
                  {engine && <p className="text-xs text-slate-500">{engine}</p>}
                </div>
                {job.result.warnings.length > 0 && (
                  <ul className="flex flex-col gap-1.5">
                    {job.result.warnings.map((warning) => (
                      <li
                        key={warning}
                        className="flex gap-2 rounded-lg bg-warnbg px-3 py-2 text-xs text-amber-100"
                        data-testid="result-warning"
                      >
                        <span className="text-amber-300" aria-hidden="true">
                          ⚠
                        </span>
                        <span>{warning}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <a
                  href={resultUrl}
                  download={fileName}
                  className="btn-primary w-full"
                  data-testid="download-link"
                >
                  <PropertyGlyph icon="download" className="size-4" />
                  <span className="truncate">Download {fileName}</span>
                </a>
                <hr className="border-line" />
              </motion.div>
            )}
          </AnimatePresence>
        </AutoHeight>

        {hasTargets && job.target && (
          <>
            <OptionsDrawer job={job} />
            <PropertiesPanel job={job} />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <p className="text-slate-500">Options apply to {labelForMime(job.target)} output.</p>
              {jobCount > 1 && (
                <button
                  type="button"
                  className="btn-outline px-3 py-1.5 text-xs"
                  onClick={() => applyOptionsToAll(job.id)}
                  data-testid="apply-to-all"
                >
                  Apply to all files
                </button>
              )}
            </div>
          </>
        )}

        <hr className="border-line" />
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="text-slate-500">Remove this file from the queue</span>
          <ConfirmButton
            onConfirm={() => removeJob(job.id)}
            className="btn-outline px-3 py-1.5 text-xs"
            armedClassName="btn-danger px-3 py-1.5 text-xs"
            label={`Remove ${job.file.name}`}
            armedLabel={`Confirm removing ${job.file.name}`}
            testId="inspector-remove"
            armedChildren="Press again to remove"
          >
            Remove
          </ConfirmButton>
        </div>
      </div>
    </div>
  );
}
