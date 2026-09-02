import type { ConvertOptions } from '../core/types';
import type { Job } from '../store/jobs';

export const LOSSY_TARGETS: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/webp',
  'image/avif',
]);

export type ResizeMode = 'none' | 'fit' | 'scale';

export function resizeMode(options: ConvertOptions): ResizeMode {
  if (options.resize?.scale !== undefined) return 'scale';
  if (options.resize?.maxWidth !== undefined || options.resize?.maxHeight !== undefined)
    return 'fit';
  return 'none';
}

/** Drops keys whose value is `undefined`, so patches can "unset" options under exactOptionalPropertyTypes. */
export function compact<T extends object>(value: {
  [K in keyof T]?: T[K] | undefined;
}): Partial<T> {
  const out: Partial<T> = {};
  for (const key of Object.keys(value) as Array<keyof T>) {
    const v = value[key];
    if (v !== undefined) out[key] = v as T[keyof T];
  }
  return out;
}

/** One-line description of the non-default options, for the collapsed card. */
export function summarizeOptions(job: Job): string {
  const { options, target } = job;
  const parts: string[] = [];
  if (target && LOSSY_TARGETS.has(target)) {
    if (options.lossless) parts.push('Lossless');
    else if (options.quality !== undefined)
      parts.push(`Quality ${Math.round(options.quality * 100)}`);
  }
  if (options.effort && options.effort !== 'balanced')
    parts.push(options.effort === 'fast' ? 'Fast' : 'Thorough');
  const mode = resizeMode(options);
  if (mode === 'scale') parts.push(`Scale ${Math.round((options.resize?.scale ?? 1) * 100)}%`);
  if (mode === 'fit')
    parts.push(`Fit ${options.resize?.maxWidth ?? '∞'}×${options.resize?.maxHeight ?? '∞'}`);
  if (options.rasterWidth) parts.push(`${options.rasterWidth} px wide`);
  if (options.metadata === 'keep') parts.push(options.keepGps ? 'Keep EXIF + GPS' : 'Keep EXIF');
  if (options.icoSizes && options.icoSizes.length) {
    parts.push(`Sizes ${[...options.icoSizes].sort((a, b) => a - b).join('/')}`);
  }
  return parts.join(' · ');
}
