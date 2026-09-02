import * as Comlink from 'comlink';
import { LIMITS } from '../../config/limits';
import { ConversionError } from '../errors';
import type { ConvertWorkerApi } from './api';

interface Slot {
  worker: Worker;
  api: Comlink.Remote<ConvertWorkerApi>;
  busy: boolean;
  /** Rejects if the worker dies (out of memory, script failure) or is cancelled. Never resolves. */
  failed: Promise<never>;
  fail: (error: ConversionError) => void;
}

export interface RunHandle<T> {
  promise: Promise<T>;
  /** Stops the work by terminating its worker; the promise rejects with `cancelled`. */
  cancel(): void;
}

const CANCELLED = () => new ConversionError('cancelled', 'Conversion cancelled.');

/**
 * Small pool of module workers (handoff §4): `hardwareConcurrency - 1`, clamped to [1, 4].
 * Workers are spawned lazily, reused, and replaced if they crash. A Comlink call to a dead
 * worker would otherwise hang forever, so every call races against the slot's failure promise.
 * Cancellation is termination: WASM cannot be interrupted, so the slot is thrown away.
 */
export class WorkerPool {
  private slots: Slot[] = [];
  private readonly waiters: Array<(slot: Slot) => void> = [];

  constructor(private readonly size: number) {}

  static defaultSize(): number {
    const cores = typeof navigator === 'undefined' ? 2 : navigator.hardwareConcurrency || 2;
    return Math.min(LIMITS.workerPoolMax, Math.max(1, cores - 1));
  }

  get spawned(): number {
    return this.slots.length;
  }

  private spawn(): Slot {
    const worker = new Worker(new URL('./convert.worker.ts', import.meta.url), {
      type: 'module',
      name: `convert-${this.slots.length}`,
    });
    let fail: (error: ConversionError) => void = () => undefined;
    const failed = new Promise<never>((_, reject) => {
      fail = reject;
      worker.addEventListener('error', (event) => {
        reject(
          new ConversionError(
            'worker-crashed',
            'The conversion worker crashed, most likely because the browser ran out of memory. Try a smaller file.',
            event.message
          )
        );
      });
    });
    failed.catch(() => undefined);
    const slot: Slot = {
      worker,
      api: Comlink.wrap<ConvertWorkerApi>(worker),
      busy: false,
      failed,
      fail,
    };
    this.slots.push(slot);
    return slot;
  }

  private acquire(): Promise<Slot> {
    const idle = this.slots.find((slot) => !slot.busy);
    if (idle) {
      idle.busy = true;
      return Promise.resolve(idle);
    }
    if (this.slots.length < this.size) {
      const slot = this.spawn();
      slot.busy = true;
      return Promise.resolve(slot);
    }
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  private release(slot: Slot): void {
    const next = this.waiters.shift();
    if (next) next(slot);
    else slot.busy = false;
  }

  private discard(slot: Slot): void {
    slot.worker.terminate();
    this.slots = this.slots.filter((s) => s !== slot);
    const next = this.waiters.shift();
    if (next) {
      const fresh = this.spawn();
      fresh.busy = true;
      next(fresh);
    }
  }

  start<T>(task: (api: Comlink.Remote<ConvertWorkerApi>) => Promise<T>): RunHandle<T> {
    let slot: Slot | null = null;
    let cancelledEarly = false;
    let rejectEarly: ((error: ConversionError) => void) | null = null;

    const promise = (async () => {
      const acquired = await Promise.race([
        this.acquire(),
        new Promise<never>((_, reject) => {
          rejectEarly = reject;
        }),
      ]);
      slot = acquired;
      if (cancelledEarly) {
        this.release(slot);
        throw CANCELLED();
      }
      let dead = false;
      try {
        return await Promise.race([task(slot.api), slot.failed]);
      } catch (error) {
        if (
          error instanceof ConversionError &&
          (error.code === 'worker-crashed' || error.code === 'cancelled')
        ) {
          dead = true;
          this.discard(slot);
        }
        throw error;
      } finally {
        if (!dead) this.release(slot);
      }
    })();

    return {
      promise,
      cancel: () => {
        if (slot) slot.fail(CANCELLED());
        else {
          cancelledEarly = true;
          rejectEarly?.(CANCELLED());
        }
      },
    };
  }

  run<T>(task: (api: Comlink.Remote<ConvertWorkerApi>) => Promise<T>): Promise<T> {
    return this.start(task).promise;
  }

  terminateAll(): void {
    for (const slot of this.slots) slot.worker.terminate();
    this.slots = [];
  }
}

let shared: WorkerPool | null = null;

export function getWorkerPool(): WorkerPool {
  shared ??= new WorkerPool(WorkerPool.defaultSize());
  return shared;
}
