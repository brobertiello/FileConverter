import { useEffect } from 'react';
import type { Job } from '../store/jobs';
import { acquireObjectUrl, objectUrlFor, releaseObjectUrl } from './jobStatus';

/**
 * A blob's object URL for the lifetime of the component showing it. URLs are shared and
 * reference-counted (see `jobStatus.ts`), so a row and the inspector showing the same blob
 * cost one URL, and the file a preview player points at is released when the panel closes.
 */
export function useBlobUrl(blob: Blob | null | undefined): string | null {
  useEffect(() => {
    if (!blob) return undefined;
    acquireObjectUrl(blob);
    return () => releaseObjectUrl(blob);
  }, [blob]);
  return blob ? objectUrlFor(blob) : null;
}

/** A result's object URL for the lifetime of the component showing it. */
export function useResultUrl(job: Job): string | null {
  return useBlobUrl(job.result?.blob ?? null);
}
