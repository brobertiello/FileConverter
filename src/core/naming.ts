import { formatForMime } from './formats';
import type { MimeType } from './types';

const BACKSLASH = String.fromCharCode(92);
/** Characters no common file system accepts in a name (the backslash escaped for the class). */
const ILLEGAL = new RegExp(`[<>:"/${BACKSLASH}${BACKSLASH}|?*]`, 'g');
/** Control characters, which no name should carry either. */
const CONTROL = /\p{Cc}/gu;
/** Long enough for any real name, short enough for every file system once the extension is on. */
const MAX_LENGTH = 120;

/** A file name without its extension (`photo.12mp.jpg` → `photo.12mp`). */
export function baseName(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

/**
 * What a typed name is allowed to be: illegal and control characters dropped, whitespace
 * collapsed, the length capped, trailing dots and spaces removed (Windows refuses them). Empty
 * when nothing usable is left, so callers fall back to the source's own name.
 */
export function cleanBaseName(typed: string): string {
  return typed
    .replace(ILLEGAL, '')
    .replace(CONTROL, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_LENGTH)
    .replace(/[. ]+$/, '');
}

/**
 * The name a result is saved under: the chosen base name when there is a usable one, else the
 * source's, with the extension of the format it became.
 */
export function outputFileName(
  sourceName: string,
  chosen: string | null | undefined,
  mime: MimeType
): string {
  const base =
    (chosen ? cleanBaseName(chosen) : '') || cleanBaseName(baseName(sourceName)) || 'converted';
  const ext = formatForMime(mime)?.extensions[0];
  return ext ? `${base}.${ext}` : base;
}

/**
 * The name a job's result has, or will have: the extension follows the result once there is
 * one, else the target. Null while nothing has been chosen.
 */
export function savedName(job: {
  file: { name: string };
  outputName: string | null;
  target: MimeType | null;
  result: { mime: MimeType } | null;
}): string | null {
  const mime = job.result?.mime ?? job.target;
  return mime ? outputFileName(job.file.name, job.outputName, mime) : null;
}
