import { create } from 'zustand';
import type { Detection } from '../core/detect';
import type { SerializedError } from '../core/errors';
import type { FileFacts } from '../core/facts';
import type { ConvertOptions, ConvertProgress, MimeType } from '../core/types';

export type JobStatus =
  'detecting' | 'ready' | 'unsupported' | 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface JobResult {
  blob: Blob;
  mime: MimeType;
  name: string;
  warnings: string[];
  dimensions?: { width: number; height: number };
  /** Seconds, for audio and video results. */
  duration?: number;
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
  /** What the file contains, probed in a worker after detection; null until known. */
  facts: FileFacts | null;
}

export interface Settings {
  /** Privacy master switch: forces every job to strip all metadata, whatever its own options say. */
  stripAllMetadata: boolean;
}

export interface Notice {
  id: string;
  text: string;
}

interface JobsState {
  jobs: Job[];
  settings: Settings;
  notices: Notice[];
  addFiles(files: File[]): string[];
  updateJob(id: string, patch: Partial<Job>): void;
  removeJob(id: string): void;
  clear(): void;
  /** Copies one job's options onto every other job (the "apply to all" button). */
  applyOptionsToAll(fromId: string): void;
  setSettings(patch: Partial<Settings>): void;
  addNotice(text: string): void;
  dismissNotice(id: string): void;
}

let counter = 0;
const nextId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/**
 * The job queue (handoff §4 "State") plus two small extras: global settings and one-line
 * notices. Orchestration (detect, plan, run in a worker) lives in `core/run.ts`, not here.
 */
export const useJobs = create<JobsState>((set) => ({
  jobs: [],
  settings: { stripAllMetadata: false },
  notices: [],

  addFiles: (files) => {
    const created: Job[] = files.map((file) => ({
      id: nextId('job'),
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
      facts: null,
    }));
    set((state) => ({ jobs: [...state.jobs, ...created] }));
    return created.map((job) => job.id);
  },

  updateJob: (id, patch) =>
    set((state) => ({
      jobs: state.jobs.map((job) => (job.id === id ? { ...job, ...patch } : job)),
    })),

  removeJob: (id) => set((state) => ({ jobs: state.jobs.filter((job) => job.id !== id) })),

  clear: () => set({ jobs: [], notices: [] }),

  applyOptionsToAll: (fromId) =>
    set((state) => {
      const source = state.jobs.find((job) => job.id === fromId);
      if (!source) return state;
      return {
        jobs: state.jobs.map((job) =>
          job.id === fromId || job.status === 'running' || job.status === 'queued'
            ? job
            : { ...job, options: { ...source.options } }
        ),
      };
    }),

  setSettings: (patch) => set((state) => ({ settings: { ...state.settings, ...patch } })),

  addNotice: (text) =>
    set((state) => ({ notices: [...state.notices, { id: nextId('notice'), text }] })),

  dismissNotice: (id) => set((state) => ({ notices: state.notices.filter((n) => n.id !== id) })),
}));
