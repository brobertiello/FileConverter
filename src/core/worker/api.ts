import type { Capability } from '../capabilities';
import type { SerializedError } from '../errors';
import type { Measurements } from '../estimates';
import type { FileFacts } from '../facts';
import type { Preview } from '../preview';
import type {
  ConversionPair,
  ConvertInput,
  ConvertOptions,
  ConvertProgress,
  ConvertResult,
  MimeType,
} from '../types';

/**
 * Contract between the main-thread pool and `convert.worker.ts`, kept in a DOM-free module so
 * both TypeScript programs (DOM lib and WebWorker lib) can import it.
 */

export type WorkerOutcome =
  { ok: true; result: ConvertResult } | { ok: false; error: SerializedError };

export interface ConvertWorkerApi {
  /** Loads the handler if needed and runs its definitive runtime check for the pair. */
  isSupported(handlerId: string, pair: ConversionPair): Promise<boolean>;
  /**
   * Runs one conversion. `onProgress` crosses the boundary as a Comlink proxy; errors come back
   * as data (`ok: false`) so no class identity is lost in structured cloning.
   */
  convert(
    handlerId: string,
    input: ConvertInput,
    output: MimeType,
    options: ConvertOptions,
    onProgress: (progress: ConvertProgress) => void
  ): Promise<WorkerOutcome>;
  /** Runtime capability dump from inside the worker (codecs can differ from the main thread). */
  probeCapabilities(): Promise<Capability[]>;
  /** Cheap inspection of a file's contents for the properties panel (headers only). */
  probeFacts(input: ConvertInput): Promise<FileFacts>;
  /** A small picture of the file (the image, a frame, cover art, a waveform); null when none. */
  preview(input: ConvertInput, facts: FileFacts | null): Promise<Preview | null>;
  /** Short encode measurements for the capabilities page (synthetic data, no network). */
  benchmark(): Promise<Measurements>;
}
