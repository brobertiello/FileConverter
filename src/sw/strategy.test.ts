import { describe, expect, it } from 'vitest';
import { CACHE_PREFIX, cacheNameFor, classify, isCacheable, shellAssetUrls } from './strategy';

const ORIGIN = 'https://convert.example';

describe('service worker strategy', () => {
  it('collects the scripts and styles the shell references, once each', () => {
    const html = `<!doctype html><html><head>
      <link rel="stylesheet" crossorigin href="/assets/index-Ab12.css">
      <script type="module" crossorigin src="/assets/index-Cd34.js"></script>
      <link rel="modulepreload" crossorigin href="/assets/vendor-Ef56.js">
      <link rel="modulepreload" href="/assets/vendor-Ef56.js">
      <link rel="icon" href="/favicon.svg">
      <a href="https://example.com/assets/not-ours.js">x</a>
    </head></html>`;
    expect(shellAssetUrls(html)).toEqual([
      '/assets/index-Ab12.css',
      '/assets/index-Cd34.js',
      '/assets/vendor-Ef56.js',
    ]);
  });

  it('names the cache after the shell content', () => {
    const a = cacheNameFor('<html>a</html>');
    const b = cacheNameFor('<html>b</html>');
    expect(a).toMatch(new RegExp(`^${CACHE_PREFIX}[0-9a-f]{8}$`));
    expect(a).not.toBe(b);
    expect(cacheNameFor('<html>a</html>')).toBe(a);
  });

  it('classifies requests', () => {
    const get = (url: string, mode?: string) => classify({ method: 'GET', url, mode }, ORIGIN);
    expect(classify({ method: 'POST', url: `${ORIGIN}/assets/x.js` }, ORIGIN)).toBe('bypass');
    expect(get('https://elsewhere.example/assets/x.js')).toBe('bypass');
    expect(get('not a url')).toBe('bypass');
    expect(get(`${ORIGIN}/assets/index-Cd34.js`)).toBe('asset');
    expect(get(`${ORIGIN}/assets/ffmpeg-core-Doc.wasm`)).toBe('asset');
    expect(get(`${ORIGIN}/how-it-works`, 'navigate')).toBe('navigation');
    expect(get(`${ORIGIN}/`, 'navigate')).toBe('navigation');
    expect(get(`${ORIGIN}/manifest.webmanifest`)).toBe('shell');
    expect(get(`${ORIGIN}/icons/icon-192.png`)).toBe('shell');
    expect(get(`${ORIGIN}/favicon.svg`)).toBe('shell');
    expect(get(`${ORIGIN}/fixtures/x.png`)).toBe('other');
  });

  it('caches only complete same-origin successes', () => {
    expect(isCacheable({ ok: true, status: 200, type: 'basic' })).toBe(true);
    expect(isCacheable({ ok: true, status: 206, type: 'basic' })).toBe(false);
    expect(isCacheable({ ok: false, status: 404, type: 'basic' })).toBe(false);
    expect(isCacheable({ ok: true, status: 200, type: 'opaque' })).toBe(false);
  });
});
