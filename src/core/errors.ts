export type ConversionErrorCode =
  | 'no-handler'
  | 'unsupported-here'
  | 'legal-gate-closed'
  | 'too-large'
  | 'decode-failed'
  | 'encode-failed'
  | 'worker-crashed'
  | 'cancelled'
  | 'unknown';

/**
 * Every failure the user can see is a ConversionError with a specific, human message
 * ("This file is 1.4 GB, too large to convert in your browser's memory"), never a bare
 * "Conversion failed". `detail` carries the technical cause for the debug view.
 */
export class ConversionError extends Error {
  readonly code: ConversionErrorCode;
  readonly detail: string | undefined;

  constructor(code: ConversionErrorCode, message: string, detail?: string) {
    super(message);
    this.name = 'ConversionError';
    this.code = code;
    this.detail = detail;
  }
}

/** Plain-object form that survives the worker boundary (structured clone drops class identity). */
export interface SerializedError {
  code: ConversionErrorCode;
  message: string;
  detail?: string;
}

const GENERIC_MESSAGE = 'Something went wrong during conversion.';

export function serializeError(error: unknown): SerializedError {
  if (error instanceof ConversionError) {
    return error.detail === undefined
      ? { code: error.code, message: error.message }
      : { code: error.code, message: error.message, detail: error.detail };
  }
  if (error instanceof Error) {
    return { code: 'unknown', message: GENERIC_MESSAGE, detail: `${error.name}: ${error.message}` };
  }
  return { code: 'unknown', message: GENERIC_MESSAGE, detail: String(error) };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? value : value.toFixed(value >= 100 ? 0 : 1)} ${units[unit]}`;
}
