import { create } from 'zustand';
import type { Detection } from '../core/detect';
import type { SerializedError } from '../core/errors';
import type { ConvertOptions, ConvertProgress, MimeType } from '../core/types';

export type JobStatus =
  'detecting' | 'ready' | 'unsupported' | 'queued' | 'running' | 'done' | 'failed';

export interface JobResult {
  blob: Blob;
  mime: MimeType;
  name: string;
  warnings: string[];
}

export interface Job {
  id: string;
  file: File;
  detection: Detection | null;
  /** Targets the planner considers reachable from the detected type. */
  targets: MimeType[];
  target: MimeType | null;
  options: ConvertOptions;
  status: JobStatus;
  progress: ConvertProgress | null;
  result: JobResult | null;
  error: SerializedError | null;
  /** Handler that produced (or is producing) the result. */
  handlerId: string | null;
}

interface JobsState {
  jobs: Job[];
  addFiles(files: File[]): string[];
  updateJob(id: string, patch: Partial<Job>): void;
  removeJob(id: string): void;
  clear(): void;
}

let counter = 0;
const nextId = () => `job-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/**
 * The job queue (handoff §4 "State"). Deliberately tiny: plain data plus four actions.
 * Orchestration (detect, plan, run in a worker) lives in `core/run.ts`, not here.
 */
export const useJobs = create<JobsState>((set) => ({
  jobs: [],

  addFiles: (files) => {
    const created: Job[] = files.map((file) => ({
      id: nextId(),
      file,
      detection: null,
      targets: [],
      target: null,
      options: {},
      status: 'detecting',
      progress: null,
      result: null,
      error: null,
      handlerId: null,
    }));
    set((state) => ({ jobs: [...state.jobs, ...created] }));
    return created.map((job) => job.id);
  },

  updateJob: (id, patch) =>
    set((state) => ({
      jobs: state.jobs.map((job) => (job.id === id ? { ...job, ...patch } : job)),
    })),

  removeJob: (id) => set((state) => ({ jobs: state.jobs.filter((job) => job.id !== id) })),

  clear: () => set({ jobs: [] }),
}));
