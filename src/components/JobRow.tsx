import { AnimatePresence, motion } from 'motion/react';
import { labelForMime } from '../core/formats';
import type { Preflight } from '../core/preflight';
import { savedName } from '../core/naming';
import { cancelJob, selectTarget } from '../core/run';
import type { MimeType } from '../core/types';
import { useJobs, type Job } from '../store/jobs';
import { ConfirmButton } from './ConfirmButton';
import { ENGINE } from './engines';
import { PropertyGlyph } from './icons';
import {
  describeDetection,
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
import { formatSeconds, summarizeOptions } from './optionsSummary';
import { Select } from './Select';
import { useTargetGroups } from './TargetOptions';
import { Thumb } from './Thumb';
import { usePreflight } from './usePreflight';
import { useResultUrl } from './useResultUrl';

/** The table's columns, shared with the header row: tick, thumb, file, becomes, [result], status, actions. */
export const ROW_GRID = 'grid-cols-[1.25rem_2.5rem_minmax(0,1fr)_11.5rem_6.5rem_4.25rem]';
export const ROW_GRID_WITH_RESULT =
  'grid-cols-[1.25rem_2.5rem_minmax(0,1fr)_11.5rem_11.5rem_6.5rem_4.25rem]';

const stop = (event: React.SyntheticEvent) => event.stopPropagation();

function CloseGlyph({ className = 'size-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <path strokeLinecap="round" d="m5 5 10 10M15 5 5 15" />
    </svg>
  );
}

function StatusPill({ job, preflight }: { job: Job; preflight: Preflight | null }) {
  const pill = statusPill(job, preflight);
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={pill.key}
        initial={{ opacity: 0, y: -4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 4 }}
        transition={{ duration: 0.15 }}
        className={`pill ${pill.className}`}
        data-testid="status-pill"
        data-preflight={pill.level ?? ''}
      >
        {job.status === 'running' && (
          <span className="size-1.5 animate-pulse rounded-full bg-sky-300" aria-hidden="true" />
        )}
        {pill.level === 'warn' && <span aria-hidden="true">⚠</span>}
        {pill.label}
      </motion.span>
    </AnimatePresence>
  );
}

function ProgressBar({ job, className = 'h-1' }: { job: Job; className?: string }) {
  const { indeterminate, percent } = progressOf(job);
  const label = phaseLabel(job);
  return (
    <div
      className={`w-full overflow-hidden rounded-full bg-line ${className}`}
      role="progressbar"
      aria-label={label}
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
  );
}

/** "1.1 MB (−64 %) · 320×240 · 0:02", with the test hooks the result facts carry. */
function ResultLine({ job }: { job: Job }) {
  const result = job.result!;
  const delta = sizeDelta(job);
  return (
    <>
      <strong className="text-slate-100">{formatBytes(result.blob.size)}</strong>
      {delta !== null && (
        <span
          className={`ml-1 font-semibold tabular-nums ${delta <= 0 ? 'text-emerald-300' : 'text-amber-300'}`}
        >
          ({formatDelta(delta)})
        </span>
      )}
      {result.dimensions && (
        <span className="text-slate-500" data-testid="result-dimensions">
          {' '}
          · {result.dimensions.width}×{result.dimensions.height}
        </span>
      )}
      {result.duration !== undefined && (
        <span className="text-slate-500" data-testid="result-duration">
          {' '}
          · {formatSeconds(result.duration)}
        </span>
      )}
    </>
  );
}

/** The inline "Becomes" dropdown, with the chosen target's engine as a dot inside the field. */
function TargetSelect({ job, className }: { job: Job; className: string }) {
  const groups = useTargetGroups(job);
  return (
    <Select
      size="sm"
      testId="target-select"
      label={`Convert ${job.file.name} to`}
      value={job.target ?? ''}
      onChange={(value) => selectTarget(job.id, value as MimeType)}
      groups={groups}
      layout="tabs"
      disabled={isBusy(job)}
      isolate
      menuWidth={288}
      className={className}
    />
  );
}

/**
 * One file in the queue. On wide screens a row of the table (the "Becomes" select stays inline,
 * so a target can change without opening anything); on phones a card. Clicking anywhere that is
 * not a control selects the file for the inspector. What the pre-flight checks found shows
 * here in short: a block or a warning in the meta line and on the status pill.
 */
export function JobRow({
  job,
  checked,
  selected,
  onSelect,
  phone,
  resultColumn,
}: {
  job: Job;
  checked: boolean;
  selected: boolean;
  onSelect: () => void;
  phone: boolean;
  /** The table shows a Result column (wide screens once anything has run). */
  resultColumn: boolean;
}) {
  const removeJob = useJobs((state) => state.removeJob);
  const setChecked = useJobs((state) => state.setChecked);
  const resultUrl = useResultUrl(job);
  const preflight = usePreflight(job);
  const busy = isBusy(job);
  const title = jobTitle(job);
  const summary = summarizeOptions(job);
  const engine = handlerLabel(job);
  const { indeterminate, percent } = progressOf(job);
  const warningCount = job.result?.warnings.length ?? 0;
  const fileName = job.result ? (savedName(job) ?? job.result.name) : '';
  const idle = job.status === 'ready';
  const block = idle ? preflight?.items.find((item) => item.level === 'block') : undefined;
  const warn = idle && !block ? preflight?.items.find((item) => item.level === 'warn') : undefined;
  const planEngine = preflight?.engine ?? null;

  const surface = selected
    ? 'border-sky-400 bg-tint'
    : checked
      ? 'border-line bg-tint'
      : 'border-line bg-panel hover:border-slate-600';

  const checkbox = (
    <input
      type="checkbox"
      className="checkbox"
      checked={checked}
      onChange={(event) => setChecked(job.id, event.target.checked)}
      onClick={stop}
      aria-label={`Select ${title}`}
      data-testid="job-check"
    />
  );

  const titleButton = (
    <button
      type="button"
      className="block w-full truncate text-left font-semibold text-slate-100 outline-none focus-visible:underline focus-visible:decoration-sky-300"
      title={job.parts ? job.parts.map((part) => part.file.name).join('\n') : job.file.name}
      onClick={(event) => {
        stop(event);
        onSelect();
      }}
      aria-label={`Show ${title} in the inspector`}
      data-testid="options-toggle"
    >
      <span data-testid="job-title">{title}</span>
    </button>
  );

  /* What the checks found, in one short line, before the file's own facts. */
  const flag = block ? (
    <span className="text-rose-300" data-testid="row-preflight" data-level="block">
      {block.text}{' '}
    </span>
  ) : warn ? (
    <span className="text-amber-300/90" data-testid="row-preflight" data-level="warn">
      <span aria-hidden="true">⚠ </span>
      {warn.text}{' '}
    </span>
  ) : null;

  /* The line under the name: what the file is, or what is happening to it right now. */
  let meta: React.ReactNode;
  if (job.status === 'unsupported') {
    meta = <span className="text-amber-200/90">{unsupportedMessage(job)}</span>;
  } else if (busy) {
    meta = (
      <span className="font-semibold text-sky-300">
        {phaseLabel(job)}
        {engine && job.status === 'running' ? (
          <span className="font-normal text-slate-500"> · {engine}</span>
        ) : null}
        {!indeterminate && <span className="font-normal text-slate-400"> · {percent} %</span>}
      </span>
    );
  } else if (job.status === 'done' && job.result && !resultColumn && !phone) {
    meta = (
      <>
        {formatBytes(jobSize(job))} → <ResultLine job={job} />
        {engine && <span className="text-slate-500"> · {engine}</span>}
      </>
    );
  } else if (job.status === 'failed' && job.error && !resultColumn) {
    meta = <span className="text-rose-300">{job.error.message}</span>;
  } else {
    meta = (
      <>
        {flag}
        {flag && '· '}
        {formatBytes(jobSize(job))} · {describeDetection(job)}
        {summary && <span className="text-slate-500"> · {summary}</span>}
        {job.status === 'cancelled' && (
          <span className="text-slate-500"> · Cancelled, nothing was written</span>
        )}
      </>
    );
  }

  const motionProps = {
    layout: 'position' as const,
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, scale: 0.98 },
    'data-testid': 'job-card',
    'data-id': job.id,
    'data-status': job.status,
    'data-handler': job.handlerId ?? '',
    'data-selected': selected ? 'true' : 'false',
    'data-checked': checked ? 'true' : 'false',
    'data-engine': planEngine ?? '',
    'data-preflight': block ? 'block' : warn ? 'warn' : idle && preflight ? 'ok' : '',
    onClick: onSelect,
  };

  if (phone) {
    return (
      <motion.li
        {...motionProps}
        className={`relative flex cursor-pointer flex-col gap-2.5 overflow-hidden rounded-xl border p-3 transition-colors ${surface}`}
      >
        <div className="grid grid-cols-[1.125rem_2.25rem_minmax(0,1fr)_auto] items-center gap-2.5">
          <span className="flex items-center justify-center">{checkbox}</span>
          <Thumb job={job} className="size-9 rounded-[9px]" />
          <div className="min-w-0">
            {titleButton}
            <p className="truncate text-xs text-slate-400">
              {(job.status === 'ready' || job.status === 'done') && job.target ? (
                <>
                  {formatBytes(jobSize(job))} · {describeDetection(job)} →{' '}
                  <strong className="text-slate-200">{labelForMime(job.target)}</strong>
                  {planEngine && job.status === 'ready' && (
                    <span className="text-slate-500"> · {ENGINE[planEngine].long}</span>
                  )}
                </>
              ) : (
                meta
              )}
            </p>
          </div>
          <StatusPill job={job} preflight={preflight} />
        </div>
        {(block || warn) && (
          <p
            className={`text-[11px] leading-snug ${block ? 'text-rose-300' : 'text-amber-300/90'}`}
            data-testid="row-preflight"
            data-level={block ? 'block' : 'warn'}
          >
            {!block && <span aria-hidden="true">⚠ </span>}
            {(block ?? warn)!.text}
          </p>
        )}
        {job.status === 'done' && job.result && resultUrl && (
          <div className="flex items-center justify-between gap-3 text-xs" data-testid="job-result">
            <div className="min-w-0">
              <p className="truncate">
                <strong className="text-slate-100">{labelForMime(job.result.mime)}</strong>{' '}
                <ResultLine job={job} />
              </p>
              {engine && <p className="text-[11px] text-slate-500">{engine}</p>}
            </div>
            <a
              href={resultUrl}
              download={fileName}
              className="btn-primary shrink-0 px-3 py-1.5 text-xs"
              data-testid="download-link"
              onClick={stop}
            >
              Download
            </a>
          </div>
        )}
        {job.status === 'done' && warningCount > 0 && (
          <ul className="flex flex-col gap-0.5">
            {job.result!.warnings.map((warning) => (
              <li
                key={warning}
                className="text-[11px] text-amber-300/90"
                data-testid="result-warning"
              >
                <span aria-hidden="true">⚠ </span>
                {warning}
              </li>
            ))}
          </ul>
        )}
        {busy && (
          <div className="flex items-center gap-3">
            <ProgressBar job={job} />
            <button
              type="button"
              className="shrink-0 text-xs font-semibold text-slate-400 hover:text-white"
              data-testid="cancel-button"
              onClick={(event) => {
                stop(event);
                cancelJob(job.id);
              }}
            >
              Cancel
            </button>
          </div>
        )}
      </motion.li>
    );
  }

  return (
    <motion.li
      {...motionProps}
      className={`relative grid cursor-pointer items-center gap-3 overflow-hidden rounded-[10px] border px-3.5 py-2.5 transition-colors ${resultColumn ? ROW_GRID_WITH_RESULT : ROW_GRID} ${surface}`}
    >
      <span className="flex items-center justify-center">{checkbox}</span>
      <Thumb job={job} />
      <div className="min-w-0">
        {titleButton}
        <p className="truncate text-xs text-slate-400">{meta}</p>
      </div>
      {job.targets.length > 0 ? (
        <TargetSelect job={job} className="font-semibold" />
      ) : (
        <span className="text-center text-slate-600" aria-hidden="true">
          —
        </span>
      )}
      {resultColumn && (
        <div className="min-w-0 text-xs">
          {busy && (
            <>
              <p className="flex justify-between gap-2">
                <span className="truncate font-semibold text-sky-300">{phaseLabel(job)}</span>
                {!indeterminate && <span className="tabular-nums text-slate-400">{percent} %</span>}
              </p>
              <ProgressBar job={job} className="mt-1.5 h-1" />
            </>
          )}
          {job.status === 'done' && job.result && (
            <>
              <p className="truncate">
                <ResultLine job={job} />
              </p>
              <p className="truncate text-[11px] text-slate-500">
                {engine}
                {warningCount > 0 && (
                  <span className="text-amber-300/90">
                    {engine ? ' · ' : ''}⚠ {warningCount} {warningCount === 1 ? 'note' : 'notes'}
                  </span>
                )}
              </p>
            </>
          )}
          {job.status === 'failed' && job.error && (
            <p className="line-clamp-2 text-rose-300">{job.error.message}</p>
          )}
          {job.status === 'cancelled' && <p className="text-slate-500">Nothing was written.</p>}
        </div>
      )}
      <span className="flex">
        <StatusPill job={job} preflight={preflight} />
      </span>
      <span className="flex items-center justify-end gap-0.5">
        {busy ? (
          <button
            type="button"
            className="btn-icon"
            data-testid="cancel-button"
            aria-label={`Cancel converting ${title}`}
            title="Cancel"
            onClick={(event) => {
              stop(event);
              cancelJob(job.id);
            }}
          >
            <svg
              viewBox="0 0 20 20"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <rect x="5" y="5" width="10" height="10" rx="1.5" />
            </svg>
          </button>
        ) : (
          <>
            {job.status === 'done' && job.result && resultUrl && (
              <a
                href={resultUrl}
                download={fileName}
                className="btn-icon text-emerald-300 hover:text-emerald-200"
                data-testid="download-link"
                aria-label={`Download ${fileName}`}
                title="Download"
                onClick={stop}
              >
                <PropertyGlyph icon="download" className="size-4" />
              </a>
            )}
            <ConfirmButton
              onConfirm={() => removeJob(job.id)}
              className="btn-icon"
              armedClassName="btn-icon bg-rose-500 text-white hover:bg-rose-400 hover:text-white"
              label={`Remove ${job.file.name}`}
              armedLabel={`Confirm removing ${job.file.name}`}
              title="Remove"
              armedTitle="Press again to remove"
              testId="remove-job"
              armedChildren={<CloseGlyph />}
            >
              <CloseGlyph />
            </ConfirmButton>
          </>
        )}
      </span>
      {busy && !resultColumn && (
        <span className="absolute inset-x-0 bottom-0" aria-hidden="true">
          <ProgressBar job={job} className="h-0.5 rounded-none" />
        </span>
      )}
    </motion.li>
  );
}
