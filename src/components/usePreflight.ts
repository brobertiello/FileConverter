import { useMemo } from 'react';
import { assessJob, assessTarget } from '../core/assess';
import type { Preflight } from '../core/preflight';
import type { HandlerStrategy, MimeType } from '../core/types';
import { useDevice } from '../store/device';
import { useJobs, type Job } from '../store/jobs';

/** The pre-flight checks for a job's current target, kept in step with the measurement and the experimental switch. */
export function usePreflight(job: Job): Preflight | null {
  const measured = useDevice((state) => state.measured);
  const experimental = useJobs((state) => state.settings.experimental);
  return useMemo(() => assessJob(job, measured, experimental), [job, measured, experimental]);
}

/** The engine each of a job's targets would run on, for the "Becomes" options. */
export function useTargetEngines(job: Job): ReadonlyMap<MimeType, HandlerStrategy | null> {
  const measured = useDevice((state) => state.measured);
  const experimental = useJobs((state) => state.settings.experimental);
  return useMemo(
    () =>
      new Map(
        job.targets.map((target) => [
          target,
          assessTarget(job, target, measured, experimental)?.engine ?? null,
        ])
      ),
    [job, measured, experimental]
  );
}
