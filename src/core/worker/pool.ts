import * as Comlink from 'comlink';
import { LIMITS } from '../../config/limits';
import { ConversionError } from '../errors';
import type { ConvertWorkerApi } from './api';

interface Slot {
  worker: Worker;
  api: Comlink.Remote<ConvertWorkerApi>;
  busy: boolean;
  /** Rejects if the worker dies (out of memory, script failure). Never resolves. */
  crashed: Promise<never>;
}

/**
 * Small pool of module workers (handoff §4): `hardwareConcurrency - 1`, clamped to [1, 4].
 * Workers are spawned lazily, reused, and replaced if they crash. A Comlink call to a dead
 * worker would otherwise hang forever, so every call races against the slot's crash promise.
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
    const crashed = new Promise<never>((_, reject) => {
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
    crashed.catch(() => undefined);
    const slot: Slot = {
      worker,
      api: Comlink.wrap<ConvertWorkerApi>(worker),
      busy: false,
      crashed,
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

  async run<T>(task: (api: Comlink.Remote<ConvertWorkerApi>) => Promise<T>): Promise<T> {
    const slot = await this.acquire();
    let dead = false;
    try {
      return await Promise.race([task(slot.api), slot.crashed]);
    } catch (error) {
      if (error instanceof ConversionError && error.code === 'worker-crashed') {
        dead = true;
        this.discard(slot);
      }
      throw error;
    } finally {
      if (!dead) this.release(slot);
    }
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
