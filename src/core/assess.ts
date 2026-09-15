import type { Job } from '../store/jobs';
import { quickDevice } from './device';
import type { Measurements } from './estimates';
import { planCandidates } from './planner';
import { preflight, type Preflight } from './preflight';
import { registry } from './run';
import type { MimeType } from './types';

/**
 * The pre-flight checks for a job as it stands: the planner's candidates for its pair, what the
 * probe found, this device, and the speed measurement if the user ran one. Pure underneath
 * (`preflight`), so this is only the glue that gathers the app's state.
 */
export function assessTarget(
  job: Job,
  target: MimeType,
  measured: Measurements | null,
  experimental: boolean
): Preflight | null {
  const mime = job.detection?.mime;
  if (!mime) return null;
  const strategies = planCandidates(
    registry,
    { input: mime, output: target },
    { experimental, kind: job.parts ? 'sequence' : 'file' }
  ).map((manifest) => manifest.strategy);
  return preflight({
    mime,
    target,
    options: job.options,
    facts: job.facts,
    bytes: job.parts ? job.parts.reduce((sum, part) => sum + part.file.size, 0) : job.file.size,
    ...(job.parts ? { parts: job.parts.length } : {}),
    strategies,
    device: quickDevice(),
    measured,
  });
}

export function assessJob(
  job: Job,
  measured: Measurements | null,
  experimental: boolean
): Preflight | null {
  return job.target ? assessTarget(job, job.target, measured, experimental) : null;
}
