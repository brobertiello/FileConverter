import { AnimatePresence } from 'motion/react';
import { runAll } from '../core/run';
import { useJobs } from '../store/jobs';
import { JobCard } from './JobCard';

export function JobList() {
  const jobs = useJobs((state) => state.jobs);
  const clear = useJobs((state) => state.clear);

  if (jobs.length === 0) return null;
  const readyCount = jobs.filter((job) => job.status === 'ready').length;

  return (
    <section className="flex flex-col gap-3" data-testid="job-list">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-slate-300">
          {jobs.length} {jobs.length === 1 ? 'file' : 'files'}
        </h3>
        <div className="flex gap-2">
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
