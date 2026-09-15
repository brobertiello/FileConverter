import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { assessJob } from '../core/assess';
import { downloadBlob, zipResults } from '../core/download';
import { formatForMime } from '../core/formats';
import { savedName } from '../core/naming';
import { createSequence, runJobs } from '../core/run';
import { useDevice } from '../store/device';
import { useJobs, type Job, type JobStatus } from '../store/jobs';
import { ConfirmButton } from '../components/ConfirmButton';
import { DropZone } from '../components/DropZone';
import { Footer } from '../components/Footer';
import { HELP } from '../components/help';
import { PropertyGlyph } from '../components/icons';
import { InfoTip } from '../components/InfoTip';
import { JobRow, ROW_GRID, ROW_GRID_WITH_RESULT } from '../components/JobRow';
import { hasRun } from '../components/jobStatus';
import { PrivacySwitch } from '../components/PrivacySwitch';
import { useSelectJob } from '../components/useHelp';
import { useIsPhone, useMediaQuery } from '../components/useMediaQuery';

const COUNT_TONES: Array<{ statuses: JobStatus[]; label: string; className: string }> = [
  { statuses: ['running', 'queued'], label: 'converting', className: 'text-sky-300' },
  { statuses: ['done'], label: 'done', className: 'text-emerald-300' },
  { statuses: ['failed'], label: 'failed', className: 'text-rose-300' },
  { statuses: ['unsupported'], label: 'unsupported', className: 'text-amber-300' },
  { statuses: ['cancelled'], label: 'cancelled', className: 'text-slate-400' },
  { statuses: ['ready'], label: 'ready', className: 'text-slate-400' },
  { statuses: ['detecting'], label: 'detecting', className: 'text-slate-500' },
];

/** "4 files · 3 done · 1 converting": the count, then every status that is present. */
function Counts({ jobs, blocked }: { jobs: Job[]; blocked: ReadonlySet<string> }) {
  return (
    <h3 className="shrink-0 text-xs text-slate-400 sm:text-sm" aria-live="polite">
      <strong className="font-semibold text-white">
        {jobs.length} {jobs.length === 1 ? 'file' : 'files'}
      </strong>
      {COUNT_TONES.map((tone) => {
        // A file the checks would stop is counted as "won't run", not as ready.
        const count = jobs.filter(
          (job) => tone.statuses.includes(job.status) && !blocked.has(job.id)
        ).length;
        if (count === 0) return null;
        return (
          <span key={tone.label} className="hidden sm:inline">
            {' '}
            · <span className={tone.className}>{`${count} ${tone.label}`}</span>
          </span>
        );
      })}
      {blocked.size > 0 && (
        <span className="hidden sm:inline" data-testid="count-blocked">
          {' '}
          · <span className="text-rose-300">{`${blocked.size} won’t run`}</span>
        </span>
      )}
    </h3>
  );
}

/** The "select all" tick: on when every row is ticked, indeterminate when some are. */
function SelectAll({ all, some }: { all: boolean; some: boolean }) {
  const checkAll = useJobs((state) => state.checkAll);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some && !all;
  }, [all, some]);
  return (
    <input
      ref={ref}
      type="checkbox"
      className="checkbox"
      checked={all}
      onChange={(event) => checkAll(event.target.checked)}
      aria-label="Select every file"
      data-testid="select-all"
    />
  );
}

/**
 * The queue: batch actions, a strip for more files, and the files themselves. Empty, it is the
 * drop zone with the promise on it. The panel beside it (or the sheet over it on small screens)
 * shows the selected file.
 */
export function ConvertPage() {
  const jobs = useJobs((state) => state.jobs);
  const checkedIds = useJobs((state) => state.checkedIds);
  const selectedId = useJobs((state) => state.selectedId);
  const clear = useJobs((state) => state.clear);
  const experimental = useJobs((state) => state.settings.experimental);
  const measured = useDevice((state) => state.measured);
  const selectJob = useSelectJob();
  const phone = useIsPhone();
  // Room for a Result column: the widest layout only; elsewhere the row's second line carries it.
  const roomForResult = useMediaQuery('(min-width: 1280px)');
  const [zipping, setZipping] = useState(false);

  if (jobs.length === 0) {
    return (
      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
        <DropZone mode="hero" />
        <Footer />
      </div>
    );
  }

  const checked = new Set(checkedIds);
  // Files the checks say would fail are not offered to Convert; their row says why.
  const blocked = new Set(
    jobs
      .filter((job) => job.status === 'ready' && assessJob(job, measured, experimental)?.blocked)
      .map((job) => job.id)
  );
  const runnable = jobs.filter((job) => job.status === 'ready' && !blocked.has(job.id));
  const readyChecked = runnable.filter((job) => checked.has(job.id));
  const readyCount = runnable.length;
  const done = jobs.filter((job) => job.status === 'done' && job.result);
  const resultColumn = roomForResult && jobs.some(hasRun);
  // The ticked idle single images, which Combine folds into one sequence (images → video,
  // experimental). Nothing ticked means nothing to combine.
  const sequenceable = jobs.filter(
    (job) =>
      checked.has(job.id) &&
      !job.parts &&
      job.detection?.mime &&
      formatForMime(job.detection.mime)?.category === 'image' &&
      job.status !== 'running' &&
      job.status !== 'queued' &&
      job.status !== 'detecting'
  );

  const downloadAll = async () => {
    setZipping(true);
    try {
      // Entries carry the names chosen in the inspector, not the ones fixed when they ran.
      const blob = await zipResults(
        done.map((job) => ({ ...job.result!, name: savedName(job) ?? job.result!.name }))
      );
      downloadBlob(blob, 'converted-files.zip');
    } finally {
      setZipping(false);
    }
  };

  const convert = () => {
    const chosen = readyChecked.length > 0 ? readyChecked : runnable;
    void runJobs(chosen.map((job) => job.id));
  };

  const combine = async () => {
    const id = await createSequence(sequenceable.map((job) => job.id));
    if (id && !phone) selectJob(id);
  };

  const convertLabel =
    readyChecked.length > 0 && readyChecked.length < readyCount
      ? `Convert (${readyChecked.length})`
      : 'Convert all';

  const downloadAllButton = done.length >= 2 && (
    <motion.button
      key="download-all"
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.15 }}
      type="button"
      data-testid="download-all"
      onClick={() => void downloadAll()}
      disabled={zipping}
      className={phone ? 'btn-primary w-full py-3 text-[15px]' : 'btn-outline'}
    >
      <PropertyGlyph icon="download" className="size-4" />
      {zipping ? 'Zipping…' : `Download all (${done.length}) as ZIP`}
    </motion.button>
  );

  return (
    <div className="flex flex-1 flex-col gap-2.5 p-3 sm:px-5 sm:py-4" data-testid="job-list">
      <div
        className="flex flex-wrap items-center gap-x-1.5 gap-y-2 px-1 sm:gap-x-3"
        data-testid="job-toolbar"
      >
        <div className="flex min-w-0 flex-1 items-center gap-x-2 sm:gap-x-4">
          <Counts jobs={jobs} blocked={blocked} />
          <PrivacySwitch />
        </div>
        <div className="flex flex-wrap gap-2 empty:hidden max-sm:order-last max-sm:w-full">
          <AnimatePresence initial={false}>
            {experimental && (
              <motion.span
                key="make-sequence"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.15 }}
                className="inline-flex items-center gap-1.5"
              >
                <button
                  type="button"
                  data-testid="make-sequence"
                  onClick={() => void combine()}
                  disabled={sequenceable.length < 2}
                  title={
                    sequenceable.length < 2
                      ? 'Tick two or more images to combine them into a video'
                      : undefined
                  }
                  className="btn-outline border-violet-400/50 text-violet-200 hover:border-violet-300"
                >
                  <PropertyGlyph icon="flask" className="size-4" toned />
                  Combine
                  {sequenceable.length >= 2 ? ` (${sequenceable.length})` : ''}
                </button>
                <InfoTip text={HELP.combineImages} label="What combining does" />
              </motion.span>
            )}
            {!phone && downloadAllButton}
          </AnimatePresence>
        </div>
        <div className="flex shrink-0 gap-x-1.5 sm:gap-2">
          <button
            type="button"
            data-testid="convert-all"
            onClick={convert}
            disabled={readyCount === 0}
            className="btn-primary max-sm:px-2.5 max-sm:text-xs"
          >
            {convertLabel}
          </button>
          <ConfirmButton
            onConfirm={clear}
            className="btn-ghost max-sm:px-2 max-sm:text-xs"
            armedClassName="btn-danger max-sm:px-2 max-sm:text-xs"
            label="Clear"
            armedLabel="Confirm clearing every file"
            testId="clear-all"
            armedChildren="Confirm"
          >
            Clear
          </ConfirmButton>
        </div>
      </div>

      <DropZone mode="strip" />

      {!phone && (
        <div
          className={`grid items-center gap-3 px-3.5 pt-1 text-[0.65rem] font-semibold tracking-[0.1em] text-slate-500 uppercase ${resultColumn ? ROW_GRID_WITH_RESULT : ROW_GRID}`}
          aria-hidden="true"
        >
          <span className="flex items-center justify-center">
            <SelectAll all={checked.size === jobs.length} some={checked.size > 0} />
          </span>
          <span />
          <span>File</span>
          <span>Becomes</span>
          {resultColumn && <span>Result</span>}
          <span>Status</span>
          <span />
        </div>
      )}

      <ul className="flex flex-col gap-1.5" aria-label="Files">
        <AnimatePresence initial={false}>
          {jobs.map((job) => (
            <JobRow
              key={job.id}
              job={job}
              checked={checked.has(job.id)}
              selected={job.id === selectedId}
              onSelect={() => selectJob(job.id)}
              phone={phone}
              resultColumn={resultColumn}
            />
          ))}
        </AnimatePresence>
      </ul>

      {phone && done.length >= 2 && (
        <div className="sticky bottom-0 -mx-3 border-t border-line bg-panel px-3 py-2.5">
          <AnimatePresence initial={false}>{downloadAllButton}</AnimatePresence>
        </div>
      )}

      <Footer className="mt-auto" />
    </div>
  );
}
