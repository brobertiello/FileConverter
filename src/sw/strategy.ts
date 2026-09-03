/**
 * Pure decisions for the service worker, kept DOM-free so they run in Node tests.
 *
 * Caching policy (D32): the app shell (index.html plus the scripts and styles it references) is
 * precached at install under a cache named after the shell's content hash, so every deploy gets
 * a fresh cache and old ones are deleted on activation. Everything under /assets/ is content
 * hashed and immutable, so it is served cache-first and cached on first use; that covers the
 * lazy codec chunks and the ffmpeg cores without downloading 65 MB of cores up front.
 */

export const CACHE_PREFIX = 'convert-';

export type RequestKind = 'bypass' | 'asset' | 'navigation' | 'shell' | 'other';

const SHELL_PATHS: ReadonlySet<string> = new Set([
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
]);

/** Scripts and styles referenced by the HTML shell, as root-relative /assets/ URLs. */
export function shellAssetUrls(html: string): string[] {
  const urls = new Set<string>();
  const attr = /\b(?:src|href)=["'](\/assets\/[^"']+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = attr.exec(html)) !== null) urls.add(match[1]!);
  return [...urls];
}

/** FNV-1a over the shell text: stable, short, and different for every deploy. */
export function cacheNameFor(html: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < html.length; i++) {
    hash ^= html.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${CACHE_PREFIX}${hash.toString(16).padStart(8, '0')}`;
}

export function classify(
  request: { method: string; url: string; mode?: string | undefined },
  origin: string
): RequestKind {
  if (request.method !== 'GET') return 'bypass';
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return 'bypass';
  }
  if (url.origin !== origin) return 'bypass';
  if (url.pathname.startsWith('/assets/')) return 'asset';
  if (request.mode === 'navigate') return 'navigation';
  if (SHELL_PATHS.has(url.pathname) || url.pathname.startsWith('/icons/')) return 'shell';
  return 'other';
}

/** Only complete, same-origin, successful responses are worth keeping. */
export function isCacheable(response: { ok: boolean; status: number; type: string }): boolean {
  return response.ok && response.status === 200 && response.type === 'basic';
}
