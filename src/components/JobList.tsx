import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { downloadBlob, zipResults } from '../core/download';
import { formatForMime } from '../core/formats';
import { createSequence, runAll } from '../core/run';
import { useJobs } from '../store/jobs';
import { ConfirmButton } from './ConfirmButton';
import { HELP } from './help';
import { PropertyGlyph } from './icons';
import { InfoTip } from './InfoTip';
import { JobCard } from './JobCard';
import { PrivacySwitch } from './PrivacySwitch';

export function JobList() {
  const jobs = useJobs((state) => state.jobs);
  const notices = useJobs((state) => state.notices);
  const clear = useJobs((state) => state.clear);
  const dismissNotice = useJobs((state) => state.dismissNotice);
  const experimental = useJobs((state) => state.settings.experimental);
  const [zipping, setZipping] = useState(false);

  if (jobs.length === 0 && notices.length === 0) return null;
  // Idle single images that could be folded into one sequence (images → video, experimental).
  const sequenceable = jobs.filter(
    (job) =>
      !job.parts &&
      job.detection?.mime &&
      formatForMime(job.detection.mime)?.category === 'image' &&
      job.status !== 'running' &&
      job.status !== 'queued' &&
      job.status !== 'detecting'
  );
  const readyCount = jobs.filter((job) => job.status === 'ready').length;
  const busyCount = jobs.filter(
    (job) => job.status === 'running' || job.status === 'queued'
  ).length;
  const failedCount = jobs.filter((job) => job.status === 'failed').length;
  const done = jobs.filter((job) => job.status === 'done' && job.result);

  const announcement =
    jobs.length === 0
      ? ''
      : busyCount > 0
        ? `${busyCount} of ${jobs.length} converting…`
        : `${done.length} of ${jobs.length} converted${failedCount ? `, ${failedCount} failed` : ''}.`;

  const downloadAll = async () => {
    setZipping(true);
    try {
      const blob = await zipResults(done.map((job) => job.result!));
      downloadBlob(blob, 'converted-files.zip');
    } finally {
      setZipping(false);
    }
  };

  return (
    <section className="flex flex-col gap-3" data-testid="job-list" aria-label="Files">
      <AnimatePresence initial={false}>
        {notices.map((notice) => (
          <p
            key={notice.id}
            role="status"
            className="flex items-center justify-between gap-3 rounded-xl border border-amber-400/20 bg-amber-400/10 px-3.5 py-2 text-sm text-amber-100"
            data-testid="notice"
          >
            <span>{notice.text}</span>
            <button
              type="button"
              className="btn-icon text-amber-200 hover:bg-amber-400/20 hover:text-white"
              onClick={() => dismissNotice(notice.id)}
              aria-label="Dismiss"
            >
              ×
            </button>
          </p>
        ))}
      </AnimatePresence>

      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      {jobs.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-x-1.5 gap-y-2 sm:gap-x-3"
          data-testid="job-toolbar"
        >
          <div className="flex min-w-0 flex-1 items-center gap-x-2 sm:gap-x-4">
            <h3 className="shrink-0 text-xs font-medium whitespace-nowrap text-slate-300 sm:text-sm">
              {jobs.length} {jobs.length === 1 ? 'file' : 'files'}
              {done.length > 0 && (
                <span className="hidden text-slate-500 sm:inline"> · {done.length} done</span>
              )}
            </h3>
            <PrivacySwitch />
          </div>
          {/* Combine and Download all: on phones these get a line of their own. */}
          <div className="flex flex-wrap gap-2 empty:hidden max-sm:order-last max-sm:w-full">
            <AnimatePresence initial={false}>
              {experimental && sequenceable.length >= 2 && (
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
                    onClick={() => void createSequence(sequenceable.map((job) => job.id))}
                    className="btn-outline"
                  >
                    <PropertyGlyph icon="flask" className="size-4" toned />
                    Combine {sequenceable.length} images into a video
                  </button>
                  <InfoTip text={HELP.combineImages} label="What combining does" />
                </motion.span>
              )}
              {done.length >= 2 && (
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
                  className="btn-outline"
                >
                  {zipping ? 'Zipping…' : `Download all (${done.length}) as ZIP`}
                </motion.button>
              )}
            </AnimatePresence>
          </div>
          <div className="flex shrink-0 gap-x-1.5 sm:gap-2">
            <button
              type="button"
              data-testid="convert-all"
              onClick={() => void runAll()}
              disabled={readyCount === 0}
              className="btn-primary max-sm:px-2 max-sm:text-xs"
            >
              Convert all
            </button>
            <ConfirmButton
              onConfirm={clear}
              className="btn-ghost max-sm:px-2 max-sm:text-xs"
              armedClassName="btn bg-rose-500 font-semibold text-white hover:bg-rose-400 max-sm:px-2 max-sm:text-xs"
              label="Clear"
              armedLabel="Confirm clearing every file"
              testId="clear-all"
              armedChildren="Confirm"
            >
              Clear
            </ConfirmButton>
          </div>
        </div>
      )}
      <ul className="flex flex-col gap-3">
        <AnimatePresence initial={false}>
          {jobs.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </AnimatePresence>
      </ul>
    </section>
  );
}
