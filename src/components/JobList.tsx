import { AnimatePresence } from 'motion/react';
import { useState } from 'react';
import { downloadBlob, zipResults } from '../core/download';
import { runAll } from '../core/run';
import { useJobs } from '../store/jobs';
import { JobCard } from './JobCard';

export function JobList() {
  const jobs = useJobs((state) => state.jobs);
  const notices = useJobs((state) => state.notices);
  const clear = useJobs((state) => state.clear);
  const dismissNotice = useJobs((state) => state.dismissNotice);
  const [zipping, setZipping] = useState(false);

  if (jobs.length === 0 && notices.length === 0) return null;
  const readyCount = jobs.filter((job) => job.status === 'ready').length;
  const done = jobs.filter((job) => job.status === 'done' && job.result);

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
    <section className="flex flex-col gap-3" data-testid="job-list">
      {notices.map((notice) => (
        <p
          key={notice.id}
          className="flex items-center justify-between gap-3 rounded-md border border-slate-700 bg-slate-900/60 px-3 py-2 text-sm text-slate-300"
          data-testid="notice"
        >
          <span>{notice.text}</span>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => dismissNotice(notice.id)}
            aria-label="Dismiss"
          >
            ×
          </button>
        </p>
      ))}

      {jobs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-slate-300">
            {jobs.length} {jobs.length === 1 ? 'file' : 'files'}
          </h3>
          <div className="flex gap-2">
            {done.length >= 2 && (
              <button
                type="button"
                data-testid="download-all"
                onClick={() => void downloadAll()}
                disabled={zipping}
                className="btn-primary"
              >
                {zipping ? 'Zipping…' : `Download all (${done.length}) as ZIP`}
              </button>
            )}
            <button
              type="button"
              data-testid="convert-all"
              onClick={() => void runAll()}
              disabled={readyCount === 0}
              className="btn-primary"
            >
              Convert all
            </button>
            <button type="button" onClick={clear} className="btn-ghost">
              Clear
            </button>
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
