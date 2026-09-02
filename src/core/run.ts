import * as Comlink from 'comlink';
import { HANDLER_MANIFESTS } from '../handlers';
import { useJobs } from '../store/jobs';
import { detectType } from './detect';
import { ConversionError, serializeError, type SerializedError } from './errors';
import { labelForMime, renameForMime } from './formats';
import { resolveCandidates, validTargets } from './planner';
import { HandlerRegistry } from './registry';
import type { ConversionPair, ConvertProgress } from './types';
import { getWorkerPool } from './worker/pool';

/**
 * Main-thread orchestration of the pipeline (handoff §4):
 * file → detect → valid targets → (user picks) → plan → worker converts → result.
 * The UI only calls `addFiles`, `runJob`, and `runAll`; everything else is internal.
 */

export const registry = new HandlerRegistry(HANDLER_MANIFESTS);

/** Error codes after which trying a heavier handler cannot help. */
const FATAL_CODES: ReadonlySet<string> = new Set(['too-large', 'cancelled']);

export async function addFiles(files: File[]): Promise<string[]> {
  const ids = useJobs.getState().addFiles(files);
  await Promise.all(
    ids.map(async (id, index) => {
      const file = files[index];
      if (!file) return;
      const detection = await detectType(file, file.name);
      const targets = detection.mime ? validTargets(registry, detection.mime) : [];
      useJobs.getState().updateJob(id, {
        detection,
        targets,
        target: targets[0] ?? null,
        status: targets.length > 0 ? 'ready' : 'unsupported',
      });
    })
  );
  return ids;
}

export async function runJob(id: string): Promise<void> {
  const { updateJob } = useJobs.getState();
  const job = useJobs.getState().jobs.find((candidate) => candidate.id === id);
  if (!job || !job.detection?.mime || !job.target) return;

  const pair: ConversionPair = { input: job.detection.mime, output: job.target };
  const pairLabel = `${labelForMime(pair.input)} → ${labelForMime(pair.output)}`;
  updateJob(id, { status: 'queued', progress: null, error: null, result: null, handlerId: null });

  const candidates = await resolveCandidates(registry, pair);
  if (candidates.length === 0) {
    updateJob(id, {
      status: 'failed',
      error: serializeError(
        new ConversionError(
          'no-handler',
          `No converter for ${pairLabel} is available in this browser.`
        )
      ),
    });
    return;
  }

  const input = { blob: job.file, mime: pair.input, name: job.file.name };
  try {
    const outcome = await getWorkerPool().run(async (api) => {
      let lastError: SerializedError | null = null;
      for (const candidate of candidates) {
        if (!(await api.isSupported(candidate.id, pair))) continue;
        updateJob(id, { status: 'running', handlerId: candidate.id });
        const onProgress = Comlink.proxy((progress: ConvertProgress) =>
          updateJob(id, { progress })
        );
        const result = await api.convert(candidate.id, input, pair.output, job.options, onProgress);
        if (result.ok) return result;
        lastError = result.error;
        if (FATAL_CODES.has(result.error.code)) break;
      }
      return {
        ok: false as const,
        error:
          lastError ??
          serializeError(
            new ConversionError(
              'unsupported-here',
              `${pairLabel} is not supported by this browser.`
            )
          ),
      };
    });

    if (outcome.ok) {
      updateJob(id, {
        status: 'done',
        progress: { phase: 'finalizing', ratio: 1 },
        result: {
          blob: outcome.result.blob,
          mime: outcome.result.mime,
          name: renameForMime(job.file.name, outcome.result.mime),
          warnings: outcome.result.warnings,
        },
      });
    } else {
      updateJob(id, { status: 'failed', error: outcome.error });
    }
  } catch (error) {
    updateJob(id, { status: 'failed', error: serializeError(error) });
  }
}

export async function runAll(): Promise<void> {
  const runnable = useJobs.getState().jobs.filter((job) => job.status === 'ready');
  await Promise.all(runnable.map((job) => runJob(job.id)));
}
