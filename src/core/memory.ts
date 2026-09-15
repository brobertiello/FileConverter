import { formatBytes } from './errors';

/**
 * How much memory this tab is using, from what the browser is willing to say. Chromium reports
 * the whole page (workers and WebAssembly heaps included) through
 * `performance.measureUserAgentSpecificMemory` once the page is cross-origin isolated, and the
 * tab's own JavaScript heap through `performance.memory`. Other browsers report nothing, and
 * the meter stays hidden rather than guessing. Nothing here leaves the page.
 */

export interface MemorySample {
  bytes: number;
  /** `page`: workers and codecs included. `heap`: this tab's scripts alone. */
  scope: 'page' | 'heap';
  /** The most the tab's scripts may use, when the browser says. */
  limit: number | null;
  /** `Date.now()` when the reading was taken. */
  at: number;
}

interface HeapInfo {
  usedJSHeapSize: number;
  totalJSHeapSize: number;
  jsHeapSizeLimit: number;
}

interface PerformanceExtras {
  memory?: HeapInfo;
  measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }>;
}

function extras(): PerformanceExtras | null {
  return typeof performance === 'undefined' ? null : (performance as unknown as PerformanceExtras);
}

function heapLimit(): number | null {
  const heap = extras()?.memory;
  return heap && heap.jsHeapSizeLimit > 0 ? heap.jsHeapSizeLimit : null;
}

/** The tab's JavaScript heap right now; synchronous, Chromium only. */
export function heapSample(now = Date.now()): MemorySample | null {
  const heap = extras()?.memory;
  if (!heap || !(heap.usedJSHeapSize > 0)) return null;
  return { bytes: heap.usedJSHeapSize, scope: 'heap', limit: heapLimit(), at: now };
}

/* Set once the browser has refused the page-wide measurement (an embedded frame, say). */
let pageRefused = false;

/** Whether the page-wide measurement exists here (it needs cross-origin isolation). */
export function canMeasurePage(): boolean {
  return (
    !pageRefused &&
    typeof extras()?.measureUserAgentSpecificMemory === 'function' &&
    typeof crossOriginIsolated !== 'undefined' &&
    crossOriginIsolated
  );
}

/**
 * The whole page's memory, workers included. Resolves after the browser's next garbage
 * collection, so it can take a few seconds; callers keep the last reading meanwhile. A browser
 * that refuses the call (a SecurityError) is not asked again.
 */
export async function pageSample(): Promise<MemorySample | null> {
  const perf = extras();
  if (!perf?.measureUserAgentSpecificMemory) return null;
  try {
    const { bytes } = await perf.measureUserAgentSpecificMemory();
    return bytes > 0 ? { bytes, scope: 'page', limit: heapLimit(), at: Date.now() } : null;
  } catch {
    pageRefused = true;
    return null;
  }
}

export function memorySupported(): boolean {
  return heapSample() !== null || canMeasurePage();
}

/** A page-wide reading is worth showing for this long before the heap alone takes over. */
export const PAGE_SAMPLE_FRESH_MS = 30_000;

/**
 * The number to show: the page-wide reading while it is fresh, never less than the heap the
 * tab reports right now (the heap moves faster during a conversion).
 */
export function combineSamples(
  page: MemorySample | null,
  heap: MemorySample | null,
  now: number
): MemorySample | null {
  const fresh = page && now - page.at <= PAGE_SAMPLE_FRESH_MS ? page : null;
  if (!fresh) return heap;
  if (!heap) return fresh;
  return {
    bytes: Math.max(fresh.bytes, heap.bytes),
    scope: 'page',
    limit: heap.limit ?? fresh.limit,
    at: now,
  };
}

export type MemoryTone = 'calm' | 'warm' | 'hot';

/** Calm under half of what the tab may use, warm under three quarters, hot above. */
export function memoryTone(sample: MemorySample): MemoryTone {
  if (sample.limit === null || sample.limit <= 0) return 'calm';
  const ratio = sample.bytes / sample.limit;
  return ratio < 0.5 ? 'calm' : ratio < 0.75 ? 'warm' : 'hot';
}

/** "1.2 GB in use by this tab, converters included · up to 4.0 GB allowed" */
export function describeMemory(sample: MemorySample): string {
  const what =
    sample.scope === 'page'
      ? 'in use by this tab, converters included'
      : 'in use by this tab’s scripts';
  const cap = sample.limit ? ` · up to ${formatBytes(sample.limit)} allowed` : '';
  return `${formatBytes(sample.bytes)} ${what}${cap}`;
}
