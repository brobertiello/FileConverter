# Architecture

Companion to `CONVERTER_HANDOFF.md` §4. This describes what is built in the scaffold and the
shape later phases must keep.

## Overview

```
main thread                                   worker (one per pool slot)
──────────────────────────────────────        ─────────────────────────────────────
DropZone ──▶ addFiles()                       HandlerRegistry (same manifests)
              │ detectType()  magic bytes      │
              │ validTargets() planner         │
              ▼                                │
           Job store (Zustand)                 │
              │ user picks target              │
              ▼                                │
           runJob() ──resolveCandidates()──▶ pool.run(api) ──▶ api.isSupported(id, pair)
                                                │              api.convert(id, input, out, opts, progress)
                                                │                │ manifest.load()  ← dynamic import, cached
                                                │                ▼
                                                │              FormatHandler.convert() → Blob
              ◀──────── WorkerOutcome ──────────┘
           result card → object URL → download
```

## The handler model

Three layers, all in `src/core/types.ts`:

- **`HandlerMeta`**: id, label, category, inputs, outputs, `strategy`, `cost`, `license`, optional
  `legalGate`. Pure data.
- **`HandlerManifest`** = meta + `probe?(pair)` + `load()`. Lives in `manifest.ts`, imported on
  the main thread through `src/handlers/index.ts`. `probe` must be cheap (a `typeof` check, a
  `VideoEncoder.isConfigSupported`, a 1×1 canvas encode) because it runs before any download.
- **`FormatHandler`** = meta + `isSupported(pair)` + `convert(input, output, options, onProgress)`.
  Lives in `handler.ts` and is only reached through `manifest.load()` inside a worker, so codec
  WASM never enters the main bundle. Vite splits it into its own chunk automatically.

Differences from the handoff's sketch, all deliberate: `convert` receives the target MIME
(handlers usually serve several outputs), `isSupported` takes the pair (capability is
per-codec, not per-handler), `strategy` is separate from `cost` (the planner sorts on strategy;
cost drives UI warnings), and results carry `warnings` so nothing is dropped silently.

Handler code compiles under both `tsconfig.app.json` (DOM lib) and `tsconfig.worker.json`
(WebWorker lib). If a handler reaches for `document` or `Image`, the worker typecheck fails,
which is the intended guard. Main-thread-only decoders (SVG rasterisation through an `<img>`)
will need an explicit `runsOn: 'main'` escape hatch when they arrive; keep it rare.

## Planner (`src/core/planner.ts`)

- `planCandidates(registry, pair)`: pure and synchronous. Filters by pair and open legal gates,
  sorts by strategy (remux > native > wasm > ffmpeg), then cost, then id.
- `resolveCandidates`: runs the cheap probes and returns the survivors in order.
- `validTargets(registry, input)`: every reachable output, royalty-free formats first.
- The runner (`src/core/run.ts`) asks the worker for the definitive `isSupported`, then converts;
  on failure it falls through to the next candidate unless the error is `too-large` or
  `cancelled`. A handler that fails to decode a file it claimed to support is therefore not fatal
  as long as a heavier handler exists.

## Workers (`src/core/worker/`)

- `pool.ts`: `min(4, max(1, hardwareConcurrency - 1))` module workers, spawned lazily, reused.
  Every call races against the slot's crash promise so an out-of-memory worker rejects instead
  of hanging; the dead worker is terminated and replaced.
- `convert.worker.ts`: exposes `ConvertWorkerApi` through Comlink, caches loaded handlers, and
  returns errors as data (`WorkerOutcome`) so class identity is not lost in structured cloning.
- Blobs cross the boundary by structured clone, which browsers implement as a cheap reference.
  Large results should move to OPFS or `showSaveFilePicker` streams (phase 3) rather than a Blob.
- ffmpeg.wasm will want a dedicated single worker rather than a pool slot: it is memory-hungry
  and its multithreading is internal (pthreads over SharedArrayBuffer).

## Detection (`src/core/detect.ts`)

`file-type` on the bytes → SVG text sniff → extension fallback, in that order. The result keeps
`claimedMime` and `extensionMismatch` so the UI can say "named like JPEG, but the bytes say PNG".
All MIME spellings normalise through `formats.ts` so handlers only ever see canonical values.

## State

`src/store/jobs.ts` is a flat list of `Job` records with four actions. Orchestration lives in
`run.ts`, not in the store, so the store stays trivially testable. Motion handles card
enter/exit through `AnimatePresence`; object URLs are memoised per Blob and revoked on unmount.

## Errors

`ConversionError(code, message, detail)` is the only error type users see. `message` is specific
and human ("Your browser cannot encode AVIF"); `detail` carries the technical cause for the
debug view. `serializeError` turns anything into `SerializedError` at the worker boundary.

## Metadata policy (handoff §6)

| Property               | Default                                              | Where it is (or will be) implemented                                                                                       |
| ---------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| EXIF orientation       | apply, then strip                                    | canvas handler: `createImageBitmap(..., { imageOrientation: 'from-image' })`; jSquash path: `exifr` + rotate before encode |
| EXIF GPS               | strip                                                | any "keep metadata" writer must drop GPS unless the user opts in                                                           |
| Other EXIF             | user toggle, default strip                           | phase 1, jSquash path only (canvas cannot carry it; the handler warns)                                                     |
| ICC profile            | preserve if the target supports it, else sRGB + warn | jSquash codecs; canvas path warns                                                                                          |
| Alpha → JPEG/BMP       | fill white (selectable), warn                        | canvas handler today                                                                                                       |
| Animation → static     | first frame, warn                                    | canvas handler today                                                                                                       |
| Audio tags / art       | preserve                                             | mediabunny metadata (phase 3)                                                                                              |
| Video rotation, tracks | preserve on remux, warn on transcode                 | mediabunny (phase 2)                                                                                                       |

A single "Privacy: strip all metadata" toggle will set `options.metadata = 'strip'` on every job
and override the per-file choice.

## Legal gate (`src/config/legal.ts`)

Handlers for HEVC, AAC, or HEIC encoding declare `legalGate`. `isGateOpen` is consulted only in
the planner, so closing a gate removes the target from the UI and from planning with no handler
changes. Defaults: HEVC and AAC open, HEIC encode closed (no encoder planned for v1).

## Headers and CSP (handoff §7)

`nginx/isolation-headers.conf` sets COOP `same-origin`, COEP `require-corp`, CORP `same-origin`,
and a CSP whose `connect-src` is `'self'`. Consequences:

- every script, style, font, and WASM binary is self-hosted; CDNs would be blocked anyway
- `crossOriginIsolated` is true, so `SharedArrayBuffer` and multithreaded ffmpeg work
- if isolation is ever lost (a proxy stripping headers), the trust line switches to
  "single-threaded" and the ffmpeg handler must fall back to `@ffmpeg/core`

The Vite dev and preview servers send the same COOP/COEP headers so behaviour matches locally.

## Testing

- Vitest (node): planner, detection, and pure helpers. Fixtures are read from `fixtures/`.
- Playwright (Chromium; WebKit opt-in with `@webkit`): runs against `vite preview` of the real
  build, uploads a fixture through the file input, asserts a typed non-empty Blob, and asserts
  that no non-GET or cross-origin request happened.
- Handler-level tests will use tiny fixtures in Playwright, because codec behaviour only exists
  in a real browser.

## Known gaps in the skeleton

- No cancellation yet (`ConversionError('cancelled')` exists; wiring an `AbortSignal` through
  Comlink is a phase 1 task).
- Heavy handler downloads are reported only as the `loading` phase with no byte progress.
- No options drawer, batch ZIP, or capabilities page yet (phase 1).
- Output is always an in-memory Blob (phase 3 adds OPFS / `showSaveFilePicker`).
