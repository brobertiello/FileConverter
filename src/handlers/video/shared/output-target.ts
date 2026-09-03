import { BufferTarget, StreamTarget, type Target } from 'mediabunny';
import type { MimeType } from '../../../core/types';

/**
 * Where a muxer writes. Large outputs stream into the Origin Private File System so a 2 GB
 * remux never has to fit in memory; the result is a `File` backed by disk, which downloads
 * cheaply. Browsers without `createWritable` in workers (Safari) fall back to an in-memory
 * buffer, which is also the right choice for small files.
 */
export interface OutputSink {
  target: Target;
  /** Whether the muxer should write monotonically (`false` allows random access, e.g. fast start). */
  streamed: boolean;
  finish(mime: MimeType): Promise<Blob>;
  discard(): Promise<void>;
}

export const OPFS_DIRECTORY = 'convert-outputs';

interface StorageWithDirectory {
  getDirectory?: () => Promise<FileSystemDirectoryHandle>;
}

function opfsAvailable(): boolean {
  const storage = (globalThis.navigator as { storage?: StorageWithDirectory } | undefined)?.storage;
  return (
    typeof storage?.getDirectory === 'function' &&
    typeof FileSystemFileHandle !== 'undefined' &&
    'createWritable' in FileSystemFileHandle.prototype
  );
}

async function createOpfsSink(): Promise<OutputSink | null> {
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(OPFS_DIRECTORY, { create: true });
    const name = `${crypto.randomUUID()}.bin`;
    const handle = await dir.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    let closed = false;
    const close = async () => {
      if (closed) return;
      closed = true;
      try {
        await writable.close();
      } catch {
        // already closed by the muxer
      }
    };
    return {
      target: new StreamTarget(writable, { chunked: true }),
      streamed: true,
      async finish(mime) {
        await close();
        const file = await handle.getFile();
        return file.type === mime ? file : new File([file], file.name, { type: mime });
      },
      async discard() {
        try {
          await writable.abort();
        } catch {
          // ignore
        }
        try {
          await dir.removeEntry(name);
        } catch {
          // ignore
        }
      },
    };
  } catch {
    return null;
  }
}

function createBufferSink(): OutputSink {
  const target = new BufferTarget();
  return {
    target,
    streamed: false,
    async finish(mime) {
      if (!target.buffer) throw new Error('The muxer produced no output.');
      return new Blob([target.buffer], { type: mime });
    },
    async discard() {
      target.buffer = null;
    },
  };
}

/** Prefers OPFS streaming for anything that might be large; small inputs stay in memory. */
export async function createOutputSink(inputBytes: number): Promise<OutputSink> {
  const LARGE = 64 * 1024 * 1024;
  if (inputBytes >= LARGE && opfsAvailable()) {
    const sink = await createOpfsSink();
    if (sink) return sink;
  }
  return createBufferSink();
}

/** Main-thread housekeeping: drop outputs left behind by earlier sessions or cancelled jobs. */
export async function purgeOutputs(): Promise<void> {
  try {
    const storage = (globalThis.navigator as { storage?: StorageWithDirectory } | undefined)
      ?.storage;
    if (typeof storage?.getDirectory !== 'function') return;
    const root = await storage.getDirectory();
    await root.removeEntry(OPFS_DIRECTORY, { recursive: true });
  } catch {
    // nothing to purge, or no OPFS
  }
}
