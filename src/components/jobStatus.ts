import { formatBytes } from '../core/errors';
import { codecLabel } from '../core/facts';
import { labelForMime } from '../core/formats';
import type { Preflight, PreflightLevel } from '../core/preflight';
import { registry } from '../core/run';
import type { ConvertPhase } from '../core/types';
import type { Job, JobStatus } from '../store/jobs';
import { formatSeconds } from './optionsSummary';

/** Phase labels so long conversions never read as a hang (handoff §9). */
export const PHASE_LABELS: Record<ConvertPhase, string> = {
  loading: 'Loading converter…',
  decoding: 'Reading…',
  converting: 'Converting…',
  encoding: 'Encoding…',
  muxing: 'Copying streams…',
  finalizing: 'Finishing…',
};

export const STATUS: Record<JobStatus, { label: string; className: string }> = {
  detecting: { label: 'Detecting', className: 'border-line text-slate-500' },
  ready: { label: 'Ready', className: 'border-line text-slate-400' },
  unsupported: { label: 'Unsupported', className: 'border-amber-400/40 text-amber-300' },
  queued: { label: 'Queued', className: 'border-sky-400/40 text-sky-300' },
  running: { label: 'Converting', className: 'border-sky-400/60 text-sky-300' },
  done: { label: 'Done', className: 'border-emerald-400/60 text-emerald-300' },
  failed: { label: 'Failed', className: 'border-rose-400/60 text-rose-300' },
  cancelled: { label: 'Cancelled', className: 'border-line text-slate-400' },
};

export interface StatusPillSpec {
  /** Changes whenever the pill should animate in afresh. */
  key: string;
  label: string;
  className: string;
  /** The pre-flight level the pill reflects, for a file that has not run yet. */
  level: PreflightLevel | null;
}

/**
 * The status pill, with what the pre-flight checks found layered over "Ready": a block names
 * itself ("Too large", "No audio") in rose, a warning keeps "Ready" in amber.
 */
export function statusPill(job: Job, preflight: Preflight | null): StatusPillSpec {
  if (job.status === 'ready' && preflight) {
    const block = preflight.items.find((item) => item.level === 'block');
    if (block) {
      return {
        key: `block-${block.id}`,
        label: block.pill ?? 'Blocked',
        className: 'border-rose-400/50 text-rose-300',
        level: 'block',
      };
    }
    if (preflight.items.some((item) => item.level === 'warn')) {
      return {
        key: 'ready-warn',
        label: 'Ready',
        className: 'border-amber-400/40 text-amber-300',
        level: 'warn',
      };
    }
  }
  const status = STATUS[job.status];
  return { key: job.status, label: status.label, className: status.className, level: null };
}

export const isBusy = (job: Job): boolean => job.status === 'running' || job.status === 'queued';

export const hasRun = (job: Job): boolean =>
  isBusy(job) || job.status === 'done' || job.status === 'failed' || job.status === 'cancelled';

export function jobTitle(job: Job): string {
  if (!job.parts) return job.file.name;
  const first = job.parts[0]!.file.name;
  const last = job.parts[job.parts.length - 1]!.file.name;
  return `${job.parts.length} images: ${first} … ${last}`;
}

export function jobSize(job: Job): number {
  return job.parts ? job.parts.reduce((sum, part) => sum + part.file.size, 0) : job.file.size;
}

export function describeDetection(job: Job): string {
  if (job.parts) {
    const kinds = [...new Set(job.parts.map((part) => labelForMime(part.mime)))];
    return `Image sequence (${kinds.join(', ')})`;
  }
  const detection = job.detection;
  if (!detection) return job.status === 'detecting' ? 'detecting…' : 'unrecognized type';
  if (!detection.mime) return 'unrecognized type';
  const label = labelForMime(detection.mime);
  if (detection.extensionMismatch && detection.claimedMime) {
    return `${label} (named like ${labelForMime(detection.claimedMime)}, but the bytes say ${label})`;
  }
  return detection.source === 'extension' ? `${label} (guessed from the file name)` : label;
}

/** Why a file cannot be converted, for the row and the inspector. */
export function unsupportedMessage(job: Job): string {
  return job.detection?.rawMime
    ? `Detected ${job.detection.rawMime}, which is not supported yet.`
    : 'Could not recognize this file type.';
}

/** What the probe found, in a few words: "3024×4032 · 12 MP", "H.264 1920×1080 · 1:34". */
export function describeFacts(job: Job): string | null {
  const facts = job.facts;
  if (!facts) return null;
  if (facts.kind === 'image') {
    if (!facts.dimensions) return null;
    const { width, height } = facts.dimensions;
    const megapixels = (width * height) / 1e6;
    const size = `${width}×${height}`;
    return megapixels >= 1
      ? `${size} · ${megapixels >= 10 ? megapixels.toFixed(0) : megapixels.toFixed(1)} MP`
      : size;
  }
  if (facts.kind === 'media') {
    const parts: string[] = [];
    if (facts.video) {
      const codec = facts.video.codec ? `${codecLabel(facts.video.codec)} ` : '';
      parts.push(`${codec}${facts.video.width}×${facts.video.height}`);
    } else if (facts.audio[0]?.codec) {
      parts.push(codecLabel(facts.audio[0].codec));
    }
    if (facts.duration > 0) parts.push(formatSeconds(facts.duration));
    return parts.length ? parts.join(' · ') : null;
  }
  return null;
}

export function phaseLabel(job: Job): string {
  return job.status === 'queued'
    ? 'Waiting for a worker…'
    : PHASE_LABELS[job.progress?.phase ?? 'loading'];
}

export function handlerLabel(job: Job): string | undefined {
  return job.handlerId ? registry.get(job.handlerId)?.label : undefined;
}

/** Progress as the bar needs it: a percentage, or indeterminate when the phase has no length. */
export function progressOf(job: Job): { indeterminate: boolean; percent: number } {
  const ratio = job.progress?.ratio;
  const indeterminate = ratio === undefined || Number.isNaN(ratio);
  const percent = indeterminate ? 0 : Math.round(Math.min(1, Math.max(0, ratio)) * 100);
  return { indeterminate, percent };
}

/** Size change of the result against the input, in percent; null without a result. */
export function sizeDelta(job: Job): number | null {
  const size = jobSize(job);
  return job.result && size > 0 ? ((job.result.blob.size - size) / size) * 100 : null;
}

export function formatDelta(delta: number): string {
  return `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${Math.abs(delta).toFixed(0)} %`;
}

export { formatBytes };

/*
 * Object URLs are memoised per blob so render stays idempotent, and reference-counted because
 * the row and the inspector show the same result at once. A URL is revoked a moment after its
 * last user is gone, not at once, so a remount (or React's development double-effect) can take
 * it back before it is lost.
 */
interface UrlEntry {
  url: string;
  users: number;
  timer: ReturnType<typeof setTimeout> | null;
}

const objectUrls = new WeakMap<Blob, UrlEntry>();

function entryFor(blob: Blob): UrlEntry {
  let entry = objectUrls.get(blob);
  if (!entry) {
    entry = { url: URL.createObjectURL(blob), users: 0, timer: null };
    objectUrls.set(blob, entry);
  }
  return entry;
}

export function objectUrlFor(blob: Blob): string {
  return entryFor(blob).url;
}

export function acquireObjectUrl(blob: Blob): void {
  const entry = entryFor(blob);
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
  entry.users += 1;
}

export function releaseObjectUrl(blob: Blob): void {
  const entry = objectUrls.get(blob);
  if (!entry) return;
  entry.users = Math.max(0, entry.users - 1);
  if (entry.users > 0 || entry.timer) return;
  entry.timer = setTimeout(() => {
    entry.timer = null;
    if (entry.users === 0) {
      URL.revokeObjectURL(entry.url);
      objectUrls.delete(blob);
    }
  }, 1000);
}
