import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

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

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
