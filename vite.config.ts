import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pkg from './package.json' with { type: 'json' };
import { build, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { shellAssetUrls } from './src/sw/strategy';

/**
 * Cross-origin isolation headers. Required for SharedArrayBuffer (multithreaded WASM such as
 * @ffmpeg/core-mt). Production serves the same headers from nginx/isolation-headers.conf; these
 * keep dev and preview behaving identically so `crossOriginIsolated` is true everywhere.
 */
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

/**
 * Codec packages locate their .wasm next to their own module URL. Vite's dev-time dependency
 * pre-bundling would move the JS and break that lookup, so they are excluded from it; the
 * production build resolves the `new URL(..., import.meta.url)` references into hashed assets.
 */
const wasmCodecPackages = [
  '@jsquash/jpeg',
  '@jsquash/png',
  '@jsquash/oxipng',
  '@jsquash/webp',
  '@jsquash/avif',
  '@jsquash/resize',
  'libheif-js',
  '@mediabunny/mp3-encoder',
  '@ffmpeg/ffmpeg',
  '@ffmpeg/util',
];

/**
 * The shell's static chunk closure: everything index.html references, plus what those chunks
 * import statically, plus the workers they spawn and what *those* import. Precaching exactly this
 * set makes the app load offline without shipping the lazy codec chunks or the ffmpeg cores up
 * front (those are cached on first use). Heavy lazily-loaded assets are excluded by name in case
 * a static reference ever sneaks in.
 */
function precacheList(outDir: string): string[] {
  const html = readFileSync(join(outDir, 'index.html'), 'utf8');
  const queue = shellAssetUrls(html);
  const seen = new Set<string>();
  const staticImport =
    /(?:^|[;{}\s)])(?:import|export)(?:[^;'"`()]*?from)?\s*["'`](\.\/[^"'`]+\.js)["'`]/g;
  const spawnedUrl = /new URL\(["'`](\/assets\/[^"'`]+)["'`]/g;
  while (queue.length) {
    const url = queue.pop()!;
    if (seen.has(url) || /ffmpeg|libheif/.test(url)) continue;
    seen.add(url);
    if (!url.endsWith('.js')) continue;
    const file = join(outDir, url);
    if (!existsSync(file)) continue;
    const code = readFileSync(file, 'utf8');
    for (const match of code.matchAll(staticImport)) queue.push(`/assets/${match[1]!.slice(2)}`);
    for (const match of code.matchAll(spawnedUrl)) queue.push(match[1]!);
  }
  return [...seen].sort();
}

/**
 * Builds the service worker as a separate, unhashed dist/sw.js after the main bundle so it can
 * control the whole origin. Lib mode with an IIFE keeps it a self-contained classic script.
 */
function serviceWorkerPlugin(): Plugin {
  let outDir = 'dist';
  let built = false;
  return {
    name: 'convert:service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    async closeBundle() {
      if (built) return;
      built = true;
      await build({
        configFile: false,
        logLevel: 'warn',
        define: {
          __APP_VERSION__: JSON.stringify(pkg.version),
          __PRECACHE__: JSON.stringify(precacheList(outDir)),
        },
        build: {
          outDir,
          emptyOutDir: false,
          sourcemap: false,
          target: 'es2022',
          lib: {
            entry: fileURLToPath(new URL('./src/sw/service.worker.ts', import.meta.url)),
            formats: ['iife'],
            name: 'sw',
            fileName: () => 'sw.js',
          },
        },
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorkerPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    alias: {
      // UTIF.js wants pako for Deflate-compressed TIFFs; fflate does the job without a second zlib.
      pako: fileURLToPath(new URL('./src/handlers/image/shared/pako-shim.ts', import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: wasmCodecPackages,
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    headers: isolationHeaders,
  },
  preview: {
    port: 4173,
    headers: isolationHeaders,
  },
  worker: {
    // ES-format workers so handler modules can be lazy-loaded with dynamic import() inside workers.
    format: 'es',
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2022',
    // libheif is a 1.4 MB lazy chunk by design; do not warn about it on every build.
    chunkSizeWarningLimit: 1600,
    /**
     * ffmpeg's pthread worker is tiny but must stay a real file: spawned from an inlined data:
     * URL it could not resolve the core module, and the CSP only allows same-origin workers.
     */
    assetsInlineLimit: (filePath) => (/ffmpeg-core.worker/.test(filePath) ? false : undefined),
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
