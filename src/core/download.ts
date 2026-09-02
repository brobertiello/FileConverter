import { zip, type AsyncZippable } from 'fflate';
import type { JobResult } from '../store/jobs';

/** Triggers a browser download of a Blob through a temporary anchor. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Give the browser a tick to start the download before revoking.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Distinct names for a set of results: `a.png`, `a (2).png`, ... */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    if (count === 0) return name;
    const dot = name.lastIndexOf('.');
    return dot > 0
      ? `${name.slice(0, dot)} (${count + 1})${name.slice(dot)}`
      : `${name} (${count + 1})`;
  });
}

/**
 * Bundles finished results into a ZIP (handoff §9 "Download all"). Entries are stored, not
 * deflated: media is already compressed and fflate's async API keeps the UI responsive.
 */
export async function zipResults(results: JobResult[]): Promise<Blob> {
  const names = uniqueNames(results.map((r) => r.name));
  const entries: AsyncZippable = {};
  await Promise.all(
    results.map(async (result, i) => {
      entries[names[i]!] = [new Uint8Array(await result.blob.arrayBuffer()), { level: 0 }];
    })
  );
  const bytes = await new Promise<Uint8Array>((resolve, reject) => {
    zip(entries, { level: 0 }, (error, data) => (error ? reject(error) : resolve(data)));
  });
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
}
