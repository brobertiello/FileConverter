# public/wasm

Self-hosted WASM binaries that are loaded **by URL at runtime** (not bundled by Vite).
Today that is only ffmpeg.wasm's core files, which `@ffmpeg/ffmpeg` fetches by URL:

- `ffmpeg-core.js`, `ffmpeg-core.wasm`, `ffmpeg-core.worker.js` (from `@ffmpeg/core-mt`)
- single-threaded fallback from `@ffmpeg/core` when `crossOriginIsolated` is false

Codec packages that ship their own `.wasm` (jSquash, heic-to, mediabunny extensions) are
imported normally and Vite emits them as content-hashed assets under `dist/assets/`.

Files here are copied verbatim into `dist/wasm/`. They must be served with
`Content-Type: application/wasm` and long cache headers (see `nginx/default.conf`).
Never load WASM from a CDN: the COEP `require-corp` policy would block it, and it
would break the "nothing leaves your device" guarantee.
