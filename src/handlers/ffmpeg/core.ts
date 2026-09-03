import { FFmpeg } from '@ffmpeg/ffmpeg';
import coreMtURL from '@ffmpeg/core-mt?url';
import coreMtWasmURL from '@ffmpeg/core-mt/wasm?url';
import coreMtWorkerURL from '@ffmpeg/core-mt/worker?url';
import coreURL from '@ffmpeg/core?url';
import coreWasmURL from '@ffmpeg/core/wasm?url';
import { ConversionError } from '../../core/errors';
import classWorkerURL from './ffmpeg.worker?worker&url';

/**
 * One ffmpeg.wasm instance per page, loaded on first use from self-hosted, content-hashed
 * assets (no CDN: the CSP and COEP would block one anyway). The multithreaded core needs
 * SharedArrayBuffer, so it is used only when the page is cross-origin isolated; otherwise the
 * single-threaded core takes over, slower but functional.
 *
 * The pthread worker (`@ffmpeg/core-mt/worker`) must remain a real file: `vite.config.ts` keeps
 * it out of the data-URL inlining, because a data: worker cannot resolve the core module URL.
 */

export type DownloadProgress = (loadedBytes: number, totalBytes: number) => void;

/** A core that cannot start (a pthread worker failing, say) must fail, not spin forever. */
const LOAD_TIMEOUT_MS = 120_000;

let instance: FFmpeg | null = null;
let loading: Promise<FFmpeg> | null = null;

/** Streams each asset through the HTTP cache so `load()` finds them locally and progress is real. */
async function warmCache(urls: string[], onProgress: DownloadProgress): Promise<void> {
  const responses = await Promise.all(urls.map((url) => fetch(url)));
  const failed = responses.find((r) => !r.ok);
  if (failed) {
    throw new ConversionError(
      'unknown',
      'The fallback converter could not be downloaded.',
      `${failed.status} ${failed.url}`
    );
  }
  const total = responses.reduce((sum, r) => sum + Number(r.headers.get('content-length') ?? 0), 0);
  let loaded = 0;
  await Promise.all(
    responses.map(async (response) => {
      const reader = response.body?.getReader();
      if (!reader) return;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        loaded += value.byteLength;
        onProgress(loaded, total);
      }
    })
  );
}

export function multithreaded(): boolean {
  return (
    typeof crossOriginIsolated !== 'undefined' &&
    crossOriginIsolated &&
    typeof SharedArrayBuffer !== 'undefined'
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ConversionError('unsupported-here', message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    );
  });
}

export async function loadFFmpeg(onProgress: DownloadProgress): Promise<FFmpeg> {
  if (instance) return instance;
  if (!loading) {
    loading = (async () => {
      const urls = multithreaded()
        ? { coreURL: coreMtURL, wasmURL: coreMtWasmURL, workerURL: coreMtWorkerURL }
        : { coreURL, wasmURL: coreWasmURL };
      await warmCache(Object.values(urls), onProgress);
      const ffmpeg = new FFmpeg();
      try {
        await withTimeout(
          ffmpeg.load({ ...urls, classWorkerURL }),
          LOAD_TIMEOUT_MS,
          'The fallback converter did not start in time. Reload the page and try again.'
        );
      } catch (error) {
        ffmpeg.terminate();
        throw error;
      }
      instance = ffmpeg;
      return ffmpeg;
    })().finally(() => {
      loading = null;
    });
  }
  return loading;
}

/** Rejects when the job is cancelled, so a job can stop waiting for a shared load. */
export function abortPromise(signal: AbortSignal | undefined): Promise<never> {
  return new Promise<never>((_, reject) => {
    signal?.addEventListener(
      'abort',
      () => reject(new ConversionError('cancelled', 'Conversion cancelled.')),
      { once: true }
    );
  });
}

/** Throws the instance away (after a cancel or a crash); the next job loads a fresh one. */
export function resetFFmpeg(): void {
  instance?.terminate();
  instance = null;
}
