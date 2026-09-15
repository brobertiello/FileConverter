import * as Comlink from 'comlink';
import { ALL_MANIFESTS } from '../handlers/main';
import { useJobs, type Job, type JobPart } from '../store/jobs';
import { detectType } from './detect';
import { ConversionError, serializeError, type SerializedError } from './errors';
import type { FileFacts } from './facts';
import { extensionOf, formatForMime, labelForMime } from './formats';
import { outputFileName } from './naming';
import { preferredTarget, resolveCandidates, validTargets, type PlannerOptions } from './planner';
import type { Preview } from './preview';
import { HandlerRegistry } from './registry';
import type {
  ConversionPair,
  ConvertInput,
  ConvertOptions,
  ConvertProgress,
  HandlerManifest,
  InputPart,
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

const jobKind = (job: Pick<Job, 'parts'>): 'file' | 'sequence' => (job.parts ? 'sequence' : 'file');

/** Planner options for a job: the experimental switch plus what kind of input it is. */
export function plannerOptionsFor(kind: 'file' | 'sequence'): PlannerOptions {
  return { experimental: useJobs.getState().settings.experimental, kind };
}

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
  const ids = store.addFiles(files);
  await Promise.all(
    ids.map(async (id, index) => {
      const file = files[index];
      if (!file) return;
      const detection = await detectType(file, file.name);
      const options = plannerOptionsFor('file');
      const targets = detection.mime ? validTargets(registry, detection.mime, options) : [];
      useJobs.getState().updateJob(id, {
        detection,
        targets,
        target: detection.mime ? preferredTarget(detection.mime, targets) : null,
        status: targets.length > 0 ? 'ready' : 'unsupported',
        ...(targets.length === 0 ? { previewState: 'done' as const } : {}),
      });
      if (detection.mime && targets.length > 0) {
        void probeJob(id, { blob: file, mime: detection.mime, name: file.name });
      }
    })
  );
  return ids;
}

/** Containers whose magic bytes say "video" even when they hold nothing but audio. */
const AUDIO_ONLY_REFINEMENT: Readonly<Partial<Record<string, MimeType>>> = {
  'video/mp4': 'audio/mp4',
  'video/quicktime': 'audio/mp4',
};

/**
 * Fills in the properties panel; a failed probe just leaves the panel empty. An MP4 or MOV that
 * turns out to have no video track is re-classified as M4A, so it is offered the audio targets
 * (and a still-picture video) rather than a remux that would copy silence over no picture.
 * Once the facts are in, the same worker pool makes the file's preview.
 */
async function probeJob(id: string, input: ConvertInput): Promise<void> {
  let facts: FileFacts;
  try {
    facts = await getWorkerPool().run((api): Promise<FileFacts> => api.probeFacts(input));
  } catch {
    facts = { kind: 'none', reason: 'probe failed' };
  }
  const job = useJobs.getState().jobs.find((candidate) => candidate.id === id);
  if (!job) return;
  const refined = AUDIO_ONLY_REFINEMENT[input.mime];
  let mime = input.mime;
  if (
    refined &&
    facts.kind === 'media' &&
    !facts.video &&
    facts.audio.length > 0 &&
    job.status === 'ready' &&
    job.detection
  ) {
    mime = refined;
    const targets = validTargets(registry, refined, plannerOptionsFor(jobKind(job)));
    useJobs.getState().updateJob(id, {
      facts,
      detection: {
        ...job.detection,
        mime: refined,
        extensionMismatch: false,
        rawMime: `${job.detection.rawMime ?? input.mime} (no video track)`,
      },
      targets,
      target:
        job.target && targets.includes(job.target) ? job.target : preferredTarget(refined, targets),
    });
  } else {
    useJobs.getState().updateJob(id, { facts });
  }
  await previewJob(id, { ...input, mime }, facts);
}

/** Asks a worker for the file's preview; a job removed meanwhile just drops the result. */
async function previewJob(id: string, input: ConvertInput, facts: FileFacts): Promise<void> {
  let preview: Preview | null = null;
  try {
    preview = await getWorkerPool().run((api) => api.preview(input, facts));
  } catch {
    // No preview is not a failure of anything the user asked for.
  }
  if (!useJobs.getState().jobs.some((job) => job.id === id)) return;
  useJobs.getState().updateJob(id, { preview, previewState: 'done' });
}

/**
 * Flips the experimental switch and re-plans every idle job: targets appear or disappear, and a
 * target that is no longer offered falls back to the usual default.
 */
export function setExperimental(on: boolean): void {
  const store = useJobs.getState();
  store.setSettings({ experimental: on });
  for (const job of useJobs.getState().jobs) {
    const mime = job.detection?.mime;
    if (!mime || job.status === 'running' || job.status === 'queued') continue;
    const kind = jobKind(job);
    const targets = validTargets(registry, mime, plannerOptionsFor(kind));
    const target =
      job.target && targets.includes(job.target)
        ? job.target
        : preferredTarget(mime, targets, kind);
    const patch: Partial<Job> = { targets, target };
    if (job.status === 'ready' && targets.length === 0) patch.status = 'unsupported';
    if (job.status === 'unsupported' && targets.length > 0) patch.status = 'ready';
    useJobs.getState().updateJob(job.id, patch);
  }
}

/** Natural order: `IMG_2.jpg` before `IMG_10.jpg`. */
const naturalCompare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;

/**
 * Folds the given image jobs into one sequence job (images → video). The originals leave the
 * list; the new job is planned with the sequence handlers only.
 */
export async function createSequence(ids: readonly string[]): Promise<string | null> {
  const store = useJobs.getState();
  const chosen = new Set(ids);
  const parts: JobPart[] = store.jobs
    .filter(
      (job) =>
        chosen.has(job.id) &&
        !job.parts &&
        job.detection?.mime &&
        formatForMime(job.detection.mime)?.category === 'image'
    )
    .map((job) => ({ file: job.file, mime: job.detection!.mime! }))
    .sort((a, b) => naturalCompare(a.file.name, b.file.name));
  if (parts.length < 2) {
    store.addNotice('A sequence needs at least two images.');
    return null;
  }
  const id = store.addSequence(parts);
  store.removeJobs(ids);
  const first = parts[0]!;
  const detection = await detectType(first.file, first.file.name);
  const targets = validTargets(registry, first.mime, plannerOptionsFor('sequence'));
  useJobs.getState().updateJob(id, {
    detection,
    targets,
    target: preferredTarget(first.mime, targets, 'sequence'),
    status: targets.length > 0 ? 'ready' : 'unsupported',
    ...(targets.length === 0 ? { previewState: 'done' as const } : {}),
  });
  if (targets.length > 0)
    void probeJob(id, { blob: first.file, mime: first.mime, name: first.file.name });
  return id;
}

/** Image formats a background picture may use: what the image pipeline can decode. */
const BACKGROUND_TYPES: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/bmp',
  'image/tiff',
  'image/heic',
  'image/heif',
]);

/** Attaches a background picture to a job (audio → video), checking its bytes first. */
export async function attachBackground(id: string, file: File | null): Promise<void> {
  const store = useJobs.getState();
  if (!file) {
    store.updateJob(id, { attachment: null });
    return;
  }
  const detection = await detectType(file, file.name);
  if (!detection.mime || !BACKGROUND_TYPES.has(detection.mime)) {
    store.addNotice(
      `${file.name} is not an image this app can decode, so it cannot be the background.`
    );
    return;
  }
  useJobs.getState().updateJob(id, {
    attachment: { file, mime: detection.mime },
    options: { ...useJobs.getState().jobs.find((j) => j.id === id)?.options, stillSource: 'image' },
  });
}

function effectiveOptions(job: Job): ConvertOptions {
  const { stripAllMetadata } = useJobs.getState().settings;
  return stripAllMetadata ? { ...job.options, metadata: 'strip', keepGps: false } : job.options;
}

const toPart = (part: JobPart): InputPart => ({
  blob: part.file,
  mime: part.mime,
  name: part.file.name,
});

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

  const candidates = await resolveCandidates(registry, pair, plannerOptionsFor(jobKind(job)));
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

  const input: ConvertInput = {
    blob: job.file,
    mime: pair.input,
    name: job.file.name,
    ...(job.attachment ? { attachment: toPart(job.attachment) } : {}),
    ...(job.parts ? { parts: job.parts.map(toPart) } : {}),
  };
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
          name: outputFileName(job.file.name, job.outputName, mime),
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

/** Converts the given jobs, skipping any that are not ready (the ticked rows of the list). */
export async function runJobs(ids: readonly string[]): Promise<void> {
  const chosen = new Set(ids);
  const runnable = useJobs
    .getState()
    .jobs.filter((job) => chosen.has(job.id) && job.status === 'ready');
  await Promise.all(runnable.map((job) => runJob(job.id)));
}

export function selectTarget(id: string, target: MimeType): void {
  useJobs.getState().updateJob(id, { target });
}
