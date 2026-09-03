import type { FFmpeg } from '@ffmpeg/ffmpeg';
import { LEGAL_GATES } from '../../config/legal';
import { LIMITS } from '../../config/limits';
import { ConversionError, formatBytes } from '../../core/errors';
import { extensionOf, formatForMime, labelForMime } from '../../core/formats';
import type { ConvertResult, FormatHandler } from '../../core/types';
import { buildFfmpegArgs } from './args';
import { abortPromise, loadFFmpeg, multithreaded, resetFFmpeg } from './core';
import { ffmpegMeta } from './manifest';

/* ffmpeg saturates every core with the multithreaded build, so jobs run one at a time. */
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

/** `localStorage['debug:ffmpeg'] = '1'` mirrors ffmpeg's log to the console for bug reports. */
function debugEnabled(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('debug:ffmpeg') === '1';
  } catch {
    return false;
  }
}

/**
 * Codec threads must stay well inside the multithreaded core's pthread pool (32 workers, spawned
 * up front): ffmpeg creating further workers from a blocked thread deadlocks the WASM instance.
 * Decoder, encoder and the pipeline's own threads all draw on the pool, hence the small cap.
 */
export function threadBudget(cores: number, mt: boolean): number {
  if (!mt) return 1;
  return Math.max(1, Math.min(4, Math.floor(cores / 2)));
}

function debugLog(...args: unknown[]): void {
  // eslint-disable-next-line no-console -- opt-in mirror of ffmpeg's log for bug reports
  console.debug(...args);
}

const DURATION = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/;
const OUTPUT_VIDEO = /Stream #\d+:\d+[^\n]*Video:[^\n]*?\s(\d{2,5})x(\d{2,5})/;

/** Best-effort facts from ffmpeg's own log: source duration and output picture size. */
export function parseFfmpegLog(lines: readonly string[]): {
  duration?: number;
  width?: number;
  height?: number;
} {
  const facts: { duration?: number; width?: number; height?: number } = {};
  const text = lines.join('\n');
  const duration = DURATION.exec(text);
  if (duration)
    facts.duration = Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]);
  const outputStart = text.indexOf('Output #0');
  if (outputStart >= 0) {
    const size = OUTPUT_VIDEO.exec(text.slice(outputStart));
    if (size) {
      facts.width = Number(size[1]);
      facts.height = Number(size[2]);
    }
  }
  return facts;
}

export const ffmpegHandler: FormatHandler = {
  ...ffmpegMeta,

  isSupported: async () => typeof WebAssembly !== 'undefined' && typeof Worker !== 'undefined',

  async convert(input, output, options, onProgress, signal) {
    if (input.blob.size > LIMITS.ffmpegRefuseBytes) {
      throw new ConversionError(
        'too-large',
        `This file is ${formatBytes(input.blob.size)}. The fallback converter keeps the whole file in memory and stops at ${formatBytes(LIMITS.ffmpegRefuseBytes)}; trim or split it first.`
      );
    }
    const warnings: string[] = [];
    if (input.blob.size > LIMITS.ffmpegWarnBytes) {
      warnings.push(
        `At ${formatBytes(input.blob.size)} this file is large for the in-browser fallback converter; expect it to be slow and to use a lot of memory.`
      );
    }
    const inputExt = extensionOf(input.name) ?? formatForMime(input.mime)?.extensions[0] ?? 'bin';
    const inputName = `input.${inputExt}`;
    const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 2) : 2;
    const plan = buildFfmpegArgs(
      inputName,
      output,
      options,
      LEGAL_GATES,
      threadBudget(cores, multithreaded())
    );
    warnings.push(...plan.warnings);

    return enqueue(async (): Promise<ConvertResult> => {
      if (signal?.aborted) throw new ConversionError('cancelled', 'Conversion cancelled.');
      onProgress({ phase: 'loading', ratio: Number.NaN });
      let ffmpeg: FFmpeg;
      try {
        // The load is shared between jobs, so a cancelled job stops waiting instead of aborting it.
        ffmpeg = await Promise.race([
          loadFFmpeg((loaded, total) =>
            onProgress({ phase: 'loading', ratio: total > 0 ? loaded / total : Number.NaN })
          ),
          abortPromise(signal),
        ]);
      } catch (error) {
        if (error instanceof ConversionError) throw error;
        throw new ConversionError(
          'unsupported-here',
          'The fallback converter could not start in this browser.',
          error instanceof Error ? `${error.name}: ${error.message}` : String(error)
        );
      }

      const logs: string[] = [];
      const debug = debugEnabled();

      if (debug) debugLog('[ffmpeg] args', plan.args.join(' '));
      const onLog = ({ message }: { message: string }) => {
        logs.push(message);
        if (logs.length > 200) logs.shift();

        if (debug) debugLog('[ffmpeg]', message);
      };
      const onFfmpegProgress = ({ progress }: { progress: number }) => {
        onProgress({
          phase: 'converting',
          ratio:
            Number.isFinite(progress) && progress >= 0 && progress <= 1 ? progress : Number.NaN,
        });
      };
      const onAbort = () => resetFFmpeg();
      signal?.addEventListener('abort', onAbort, { once: true });
      ffmpeg.on('log', onLog);
      ffmpeg.on('progress', onFfmpegProgress);
      try {
        onProgress({ phase: 'decoding', ratio: Number.NaN });
        await ffmpeg.writeFile(inputName, new Uint8Array(await input.blob.arrayBuffer()));
        onProgress({ phase: 'converting', ratio: 0 });
        const exitCode = await ffmpeg.exec(plan.args, -1, signal ? { signal } : {});
        if (signal?.aborted) throw new ConversionError('cancelled', 'Conversion cancelled.');
        if (exitCode !== 0) {
          throw new ConversionError(
            'encode-failed',
            `ffmpeg could not convert this file to ${labelForMime(output)}.`,
            logs.slice(-12).join('\n')
          );
        }
        onProgress({ phase: 'finalizing', ratio: Number.NaN });
        const data = await ffmpeg.readFile(plan.outputName);
        if (typeof data === 'string' || data.byteLength === 0) {
          throw new ConversionError(
            'encode-failed',
            `ffmpeg produced an empty ${labelForMime(output)} file.`,
            logs.slice(-12).join('\n')
          );
        }
        const bytes = data as Uint8Array<ArrayBuffer>;
        const facts = parseFfmpegLog(logs);
        const result: ConvertResult = {
          blob: new Blob([bytes], { type: output }),
          mime: output,
          warnings,
        };
        if (facts.width && facts.height && output !== 'image/gif')
          result.dimensions = { width: facts.width, height: facts.height };
        if (facts.duration !== undefined) {
          const start = options.trim?.start ?? 0;
          const end = options.trim?.end ?? facts.duration;
          result.duration = Math.max(0, Math.min(facts.duration, end) - start);
        }
        return result;
      } catch (error) {
        if (signal?.aborted) throw new ConversionError('cancelled', 'Conversion cancelled.');
        if (error instanceof ConversionError) throw error;
        throw new ConversionError(
          'encode-failed',
          `ffmpeg failed while converting to ${labelForMime(output)}.`,
          `${error instanceof Error ? error.message : String(error)}\n${logs.slice(-12).join('\n')}`
        );
      } finally {
        signal?.removeEventListener('abort', onAbort);
        ffmpeg.off('log', onLog);
        ffmpeg.off('progress', onFfmpegProgress);
        if (!signal?.aborted) {
          await ffmpeg.deleteFile(inputName).catch(() => undefined);
          await ffmpeg.deleteFile(plan.outputName).catch(() => undefined);
        }
      }
    });
  },
};
