import { create } from 'zustand';
import { describeDevice, type DeviceStats } from '../core/device';
import type { Measurements } from '../core/estimates';
import {
  canMeasurePage,
  combineSamples,
  heapSample,
  memorySupported,
  pageSample,
  type MemorySample,
} from '../core/memory';
import { getWorkerPool } from '../core/worker/pool';
import { useJobs } from './jobs';

/** How often the meter reads the heap: quickly while something converts, lazily otherwise. */
const HEAP_INTERVAL_MS = { busy: 1000, idle: 4000 };
/** The page-wide reading nudges the browser's garbage collector, so it is asked for rarely. */
const PAGE_INTERVAL_MS = { busy: 10_000, idle: 30_000 };

interface DeviceState {
  /** What the browser says about this machine; loaded once, on demand. */
  stats: DeviceStats | null;
  /** The opt-in speed measurement, kept so pre-flight estimates can use it anywhere. */
  measured: Measurements | null;
  measuring: 'idle' | 'running' | 'failed';
  /** The latest memory reading, or null where the browser exposes none. */
  memory: MemorySample | null;
  load(): Promise<void>;
  measure(): Promise<void>;
  /** Starts the memory meter; returns the function that stops it. */
  watchMemory(): () => void;
}

let loading: Promise<void> | null = null;

export const useDevice = create<DeviceState>((set, get) => ({
  stats: null,
  measured: null,
  measuring: 'idle',
  memory: null,

  load: () => {
    if (get().stats) return Promise.resolve();
    loading ??= describeDevice()
      .then((stats) => set({ stats }))
      .catch(() => undefined)
      .finally(() => {
        loading = null;
      });
    return loading;
  },

  measure: async () => {
    set({ measuring: 'running' });
    try {
      const measured = await getWorkerPool().run((api) => api.benchmark());
      set({ measured, measuring: 'idle' });
    } catch {
      set({ measuring: 'failed' });
    }
  },

  watchMemory: () => {
    if (!memorySupported()) return () => undefined;
    let page: MemorySample | null = null;
    let pageAskedAt = 0;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    const busy = () =>
      useJobs.getState().jobs.some((job) => job.status === 'running' || job.status === 'queued');

    const tick = () => {
      if (stopped) return;
      const now = Date.now();
      const active = busy();
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        const pageDue =
          now - pageAskedAt >= (active ? PAGE_INTERVAL_MS.busy : PAGE_INTERVAL_MS.idle);
        if (canMeasurePage() && !inFlight && pageDue) {
          inFlight = true;
          pageAskedAt = now;
          void pageSample().then((sample) => {
            inFlight = false;
            if (stopped || !sample) return;
            page = sample;
            set({ memory: combineSamples(page, heapSample(), Date.now()) });
          });
        }
        set({ memory: combineSamples(page, heapSample(now), now) });
      }
      timer = setTimeout(tick, active ? HEAP_INTERVAL_MS.busy : HEAP_INTERVAL_MS.idle);
    };
    tick();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  },
}));
