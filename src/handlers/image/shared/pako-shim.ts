import { inflateSync, unzlibSync } from 'fflate';

/**
 * UTIF.js expects a `pako` global (or module) for Deflate-compressed TIFF strips. This shim
 * gives it fflate, which the app already ships, so no second zlib implementation is bundled.
 * `vite.config.ts` aliases `pako` here, and `decode.ts` also installs it as a global.
 */
export function inflate(data: Uint8Array): Uint8Array {
  try {
    return unzlibSync(data);
  } catch {
    return inflateSync(data);
  }
}

export function installPakoGlobal(): void {
  const g = globalThis as { pako?: { inflate: (data: Uint8Array) => Uint8Array } };
  g.pako ??= { inflate };
}

export default { inflate };
