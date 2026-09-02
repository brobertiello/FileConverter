import type { EncodeEffort } from '../../../../core/types';

/** Quality as an integer percentage, defaulting when the option is absent or out of range. */
export function qualityPercent(quality: number | undefined, fallback: number): number {
  const q = quality === undefined || !Number.isFinite(quality) ? fallback : quality;
  return Math.round(Math.min(1, Math.max(0, q)) * 100);
}

export function effortOrDefault(effort: EncodeEffort | undefined): EncodeEffort {
  return effort ?? 'balanced';
}

/** Copies an ArrayBuffer result into a fresh, ArrayBuffer-backed Uint8Array. */
export function bytesOf(buffer: ArrayBuffer | Uint8Array): Uint8Array<ArrayBuffer> {
  if (buffer instanceof Uint8Array) {
    return new Uint8Array(
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer
    );
  }
  return new Uint8Array(buffer);
}
