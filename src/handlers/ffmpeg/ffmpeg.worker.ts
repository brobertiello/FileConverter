/**
 * Worker entry for @ffmpeg/ffmpeg. The package's own worker script has relative imports, so it
 * cannot be served raw; bundling it through this entry gives Vite a self-contained module worker
 * whose URL the handler passes as `classWorkerURL`.
 */
import '@ffmpeg/ffmpeg/worker';
