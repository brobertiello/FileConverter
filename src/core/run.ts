import * as Comlink from 'comlink';
import { LIMITS, isLikelyMobile } from '../config/limits';
import { ALL_MANIFESTS } from '../handlers/main';
import { useJobs, type Job } from '../store/jobs';
import { detectType } from './detect';
import { ConversionError, formatBytes, serializeError, type SerializedError } from './errors';
import type { FileFacts } from './facts';
import { extensionOf, labelForMime, renameForMime } from './formats';
import { preferredTarget, resolveCandidates, validTargets } from './planner';
import { HandlerRegistry } from './registry';
import type {
  ConversionPair,
  ConvertInput,
  ConvertOptions,
  ConvertProgress,
  HandlerManifest,
  MimeType,
} from './types';
import type { WorkerOutcome } from './worker/api';
import { getWorkerPool } from './worker/pool';

/**
 * Main-thread orchestration of the pipeline (handoff §4):
 * file → detect → valid targets → (user picks) → plan → worker converts → result.
 * The UI only calls `addFiles`, `runJob`, `runAll`, and `cancelJob`; everything else is internal.
 */

export const registry = new HandlerRegistry(ALL_MANIFESTS);

/** Error codes after which trying a heavier handler cannot help. */
const FATAL_CODES: ReadonlySet<string> = new Set(['too-large', 'cancelled']);

const activeCancels = new Map<string, () => void>();

const baseName = (name: string) => name.replace(/\.[a-z0-9]+$/i, '').toLowerCase();

/**
 * iPhone Live Photos arrive as an image plus a `.MOV` with the same base name. The video half is
 * a sidecar nobody means to convert, so it is dropped from the batch with a notice (handoff §5).
 */
export function partitionLivePhotoSidecars(files: File[]): { files: File[]; sidecars: File[] } {
  const stills = new Set(
    files
      .filter((f) => ['heic', 'heif', 'jpg', 'jpeg'].includes(extensionOf(f.name) ?? ''))
      .map((f) => baseName(f.name))
  );
  const sidecars: File[] = [];
  const kept: File[] = [];
  for (const file of files) {
    const ext = extensionOf(file.name);
    if ((ext === 'mov' || ext === 'mp4') && stills.has(baseName(file.name))) sidecars.push(file);
    else kept.push(file);
  }
  return { files: kept, sidecars };
}

export async function addFiles(input: File[]): Promise<string[]> {
  const { files, sidecars } = partitionLivePhotoSidecars(input);
  const store = useJobs.getState();
  for (const sidecar of sidecars) {
    store.addNotice(`Skipped ${sidecar.name}: it is the video half of a Live Photo.`);
  }
  if (typeof navigator !== 'undefined' && isLikelyMobile(navigator.userAgent)) {
    for (const file of files.filter((f) => f.size > LIMITS.mobileWarnBytes)) {
      store.addNotice(
        `${file.name} is ${formatBytes(file.size)}. Phone browsers have little memory to spare, so a conversion this large may fail; a laptop is the safer bet.`
      );
    }
  }
  const ids = store.addFiles(files);
  await Promise.all(
    ids.map(async (id, index) => {
      const file = files[index];
      if (!file) return;
      const detection = await detectType(file, file.name);
      const targets = detection.mime ? validTargets(registry, detection.mime) : [];
      useJobs.getState().updateJob(id, {
        detection,
        targets,
        target: detection.mime ? preferredTarget(detection.mime, targets) : null,
        status: targets.length > 0 ? 'ready' : 'unsupported',
      });
      if (detection.mime && targets.length > 0) {
        void probeJob(id, { blob: file, mime: detection.mime, name: file.name });
      }
    })
  );
  return ids;
}

/** Fills in the properties panel; a failed probe just leaves the panel empty. */
async function probeJob(id: string, input: ConvertInput): Promise<void> {
  try {
    const facts: FileFacts = await getWorkerPool().run((api): Promise<FileFacts> =>
      api.probeFacts(input)
    );
    useJobs.getState().updateJob(id, { facts });
  } catch {
    useJobs.getState().updateJob(id, { facts: { kind: 'none', reason: 'probe failed' } });
  }
}

function effectiveOptions(job: Job): ConvertOptions {
  const { stripAllMetadata } = useJobs.getState().settings;
  return stripAllMetadata ? { ...job.options, metadata: 'strip', keepGps: false } : job.options;
}

async function runOnMainThread(
  candidate: HandlerManifest,
  input: ConvertInput,
  pair: ConversionPair,
  options: ConvertOptions,
  onProgress: (progress: ConvertProgress) => void,
  isCancelled: () => boolean,
  signal: AbortSignal
): Promise<WorkerOutcome | null> {
  try {
    const handler = await candidate.load();
    if (!(await handler.isSupported(pair))) return null;
    const result = await handler.convert(input, pair.output, options, onProgress, signal);
    if (isCancelled())
      return {
        ok: false,
        error: serializeError(new ConversionError('cancelled', 'Conversion cancelled.')),
      };
    return { ok: true, result };
  } catch (error) {
    return { ok: false, error: serializeError(error) };
  }
}

export async function runJob(id: string): Promise<void> {
  const { updateJob } = useJobs.getState();
  const job = useJobs.getState().jobs.find((candidate) => candidate.id === id);
  if (!job || !job.detection?.mime || !job.target) return;

  const pair: ConversionPair = { input: job.detection.mime, output: job.target };
  const pairLabel = `${labelForMime(pair.input)} → ${labelForMime(pair.output)}`;
  const options = effectiveOptions(job);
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

  const input: ConvertInput = { blob: job.file, mime: pair.input, name: job.file.name };
  const onProgress = (progress: ConvertProgress) => updateJob(id, { progress });
  let cancelled = false;
  const unsupported = (): SerializedError =>
    serializeError(
      new ConversionError('unsupported-here', `${pairLabel} is not supported by this browser.`)
    );

  try {
    let outcome: WorkerOutcome | null = null;
    let lastError: SerializedError | null = null;

    for (const candidate of candidates) {
      if (cancelled) break;
      if (candidate.runsOn === 'main') {
        const controller = new AbortController();
        activeCancels.set(id, () => {
          cancelled = true;
          controller.abort();
        });
        updateJob(id, { status: 'running', handlerId: candidate.id });
        outcome = await runOnMainThread(
          candidate,
          input,
          pair,
          options,
          onProgress,
          () => cancelled,
          controller.signal
        );
        activeCancels.delete(id);
      } else {
        const handle = getWorkerPool().start(async (api) => {
          if (!(await api.isSupported(candidate.id, pair))) return null;
          updateJob(id, { status: 'running', handlerId: candidate.id });
          return api.convert(candidate.id, input, pair.output, options, Comlink.proxy(onProgress));
        });
        activeCancels.set(id, handle.cancel);
        try {
          outcome = await handle.promise;
        } finally {
          activeCancels.delete(id);
        }
      }
      if (outcome === null) continue; // handler declined this pair at runtime
      if (outcome.ok) break;
      lastError = outcome.error;
      if (FATAL_CODES.has(outcome.error.code)) break;
      outcome = null;
    }

    if (outcome?.ok) {
      const { blob, mime, warnings, dimensions, duration } = outcome.result;
      updateJob(id, {
        status: 'done',
        progress: { phase: 'finalizing', ratio: 1 },
        result: {
          blob,
          mime,
          name: renameForMime(job.file.name, mime),
          warnings,
          ...(dimensions ? { dimensions } : {}),
          ...(duration !== undefined ? { duration } : {}),
        },
      });
    } else {
      const error = outcome && !outcome.ok ? outcome.error : (lastError ?? unsupported());
      updateJob(id, {
        status: error.code === 'cancelled' ? 'cancelled' : 'failed',
        error,
        progress: null,
      });
    }
  } catch (error) {
    const serialized = serializeError(error);
    updateJob(id, {
      status: serialized.code === 'cancelled' ? 'cancelled' : 'failed',
      error: serialized,
      progress: null,
    });
  }
}

export function cancelJob(id: string): void {
  const job = useJobs.getState().jobs.find((candidate) => candidate.id === id);
  if (!job) return;
  const cancel = activeCancels.get(id);
  if (cancel) cancel();
  else if (job.status === 'queued') {
    useJobs.getState().updateJob(id, {
      status: 'cancelled',
      error: serializeError(new ConversionError('cancelled', 'Conversion cancelled.')),
    });
  }
}

export async function runAll(): Promise<void> {
  const runnable = useJobs.getState().jobs.filter((job) => job.status === 'ready');
  await Promise.all(runnable.map((job) => runJob(job.id)));
}

export function selectTarget(id: string, target: MimeType): void {
  useJobs.getState().updateJob(id, { target });
}
