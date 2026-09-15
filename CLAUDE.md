# CLAUDE.md

Client-side file converter (images, audio, video). React 19 + TypeScript + Vite 8; every
conversion runs in the browser. `CONVERTER_HANDOFF.md` is the full brief; `docs/` holds the
development plan, architecture notes, decision log, and deployment guide.

## Commands

- `npm run dev` — Vite on http://localhost:5173, serving COOP/COEP so `crossOriginIsolated` is true
- `npm run check` — lint + typecheck + unit tests. Run it before calling any task done.
- `npm run build` — typecheck, then production build into `dist/`
- `npm test` / `npm run test:watch` — Vitest, node environment; tests sit next to code as `*.test.ts`
- `npm run test:e2e` — Playwright against the production build (`npx playwright install chromium` once).
  Run it for any change to handlers, the pipeline, or the UI; it is the only place codecs really execute.
- `npm run fixtures` — regenerates `fixtures/**` and `public/icons/*` through a real browser; commit the outputs
- `npm run samples` — regenerates `samples/**`, the hand-testing pack (synthetic photos, music and clips,
  plus edge cases that should warn or refuse); `samples/README.md` says what each file is for
- `npm run bench` — engine timings on a synthetic 10 s clip for `docs/PERFORMANCE.md`; not part of CI
- `docker compose up --build` — production-like container on http://localhost:3000 with the real nginx headers

## Non-negotiables (handoff §3)

1. No file bytes leave the device. No network fallback, no analytics, no third-party error reporting.
   The CSP in `nginx/isolation-headers.conf` enforces `connect-src 'self'`; never loosen it.
2. All conversion work runs in Web Workers (`src/core/worker/`). The main thread renders UI and runs cheap probes.
   Exceptions are `svg-raster` and `ffmpeg-wasm` (`runsOn: 'main'`, listed only in
   `src/handlers/main.ts`); ffmpeg orchestrates from the main thread, its work runs in its own worker.
3. Detect types by magic bytes (`src/core/detect.ts`), never by extension alone.
4. Runtime capability checks only. Never hardcode "browser X can't do Y"; probe through `src/core/capabilities.ts`.
5. Patent-murky capabilities (HEVC, AAC, HEIC encode) declare a `legalGate` on the handler and are switched in `src/config/legal.ts`.
6. Oversized or impossible inputs fail loudly with a specific `ConversionError` message. Never fall back to a server.
7. Everything is self-hosted. COEP `require-corp` blocks cross-origin resources anyway, so no CDNs, ever.
8. Metadata policy (handoff §6): orientation baked in, GPS and thumbnail stripped unless the user opts in,
   ICC carried only when the pixels still match it. Every compromise goes into `warnings`.

## Architecture in one breath

`File` → `detectType` → `validTargets` (planner over the `HandlerRegistry`) → user picks a target →
`runJob` → `WorkerPool` (or main thread) → the worker lazily `load()`s the handler module →
`FormatHandler.convert` → result Blob → download (or ZIP).

- Add a converter: create `src/handlers/<category>/<name>/{manifest.ts,handler.ts}` and add the
  manifest to `src/handlers/index.ts` (worker) or `src/handlers/main.ts` (main thread). Manifests
  are light (metadata plus a cheap `probe`); `handler.ts` is only ever imported through `manifest.load()`.
- Image conversions go through `src/handlers/image/shared/pipeline.ts`: metadata → decode
  (managed or raw) → orientation → resize → alpha policy → encode → metadata policy. Add an image
  format by adding a decoder in `decode.ts` and/or an encoder in `encoders/`, not a new handler.
- Video conversions go through `src/handlers/video/shared/`: `inspect` → `plan` (pure, unit-tested:
  copy vs re-encode per track, codec choice, gates) → `convert` (mediabunny `Conversion`) → OPFS or
  memory sink. Sizes are planned in display space because mediabunny rotates before resizing.
- Audio conversions go through `src/handlers/audio/shared/`: `plan` (pure) → `convert` (mediabunny
  `Conversion` with the LAME MP3 encoder and the in-house FLAC encoder registered as custom
  encoders; AIFF bridged through WAV). Tags are kept by default for audio, stripped elsewhere.
- The ffmpeg fallback lives in `src/handlers/ffmpeg/`: `args` (pure, unit-tested argv builder) →
  `core` (one instance per page, both cores as hashed assets, multithreaded only when isolated) →
  `handler` (size gate before load, job queue, `terminate()` on cancel). Keep `-threads` ≤ 4 (the
  core's pthread pool is 32 and ffmpeg deadlocks past it) and never emit libvpx-vp9 (it crashes).
- Files are probed in a worker after detection (`src/core/probe.ts`) into `job.facts`;
  `src/core/facts.ts` (pure, unit-tested) turns facts + target + options into the property rows
  the drawer's `PropertiesPanel` renders, and its capability tables must mirror the handlers.
- Conversions that draw rather than swap containers (GIF → video, audio → video, video → frame or
  contact sheet, audio → waveform/spectrogram, images → video/GIF) build on
  `src/handlers/video/shared/compose.ts` (codec choice + `CanvasSource`) and the pure helpers next
  to them (`gif-walk`, `animation`, `peaks`, `fft`, `render`, `sequence`). Handlers marked
  `experimental` are offered only while `settings.experimental` is on (planner `isOffered`);
  `accepts: 'sequence'` handlers see only sequence jobs (`job.parts`); `job.attachment` carries a
  companion picture. Ideas not built yet live in `docs/ROADMAP.md`.
- One page, laid out as a workbench (D53): a fixed header (`src/components/Header.tsx`), the queue
  (`src/pages/ConvertPage.tsx` → `JobRow`) and a side panel that is either the help
  (`HelpPanel`: How it works, Formats, This device, driven by the routes `/how-it-works`,
  `/formats`, `/capabilities`) or the `Inspector` for the selected row (`selectedId` in the store;
  options, properties, result). Below `lg` both open as bottom sheets (`Sheet.tsx`, a native
  `<dialog>`). Ticked rows (`checkedIds`) scope Convert and Combine.
- Every dropdown is `Select` (`src/components/Select.tsx`); never render a native `<select>`. The
  target lists come from `useTargetGroups` (`TargetOptions.tsx`) as tabs by kind, the upload's
  own kind first, with locked tabs for what only the experimental switch (in the footer) offers;
  Combine acts on ticked rows only. A result's file name is
  `savedName(job)` (`src/core/naming.ts`, from `Job.outputName`); nothing else builds names. In
  e2e tests drive dropdowns with `choose()` and `optionText()` from `tests/e2e/ui.ts` and assert
  on the field's `data-value`; `selectOption` does not apply.
- The This device tab reads the device (`src/core/device.ts`), explains it (`src/core/estimates.ts`,
  pure and unit-tested; its numbers must mirror the pool size, thread cap and memory gates) and
  measures encoders on demand (`src/core/bench.ts` in a pool worker). The measurement, the device
  stats and the memory readings (`src/core/memory.ts`) live in `src/store/device.ts`.
- After the probe, the same worker makes a preview (`src/core/preview.ts`: image, keyframe, cover
  art or waveform) shown by `Thumb` and `SourcePreview`. `src/core/preflight.ts` (pure, unit-tested)
  says which engine a pair really comes down to and lists every limit before converting; it must
  mirror the handlers' gates (`LIMITS`), the video/audio plans' copy rules and mediabunny's
  container tables. `src/core/assess.ts` gathers its inputs from a job; blocked jobs stay `ready`
  but are kept out of Convert.
- Offline lives in `src/sw/`: `strategy.ts` (pure, unit-tested) → `service.worker.ts` (built to
  `dist/sw.js` by the plugin in `vite.config.ts`) → `register.ts` (production only). Playwright
  blocks service workers globally; only `tests/e2e/pwa.spec.ts` opts in.
- ffmpeg.wasm does not work under `npm run dev` (its pthread workers cannot import the core through
  Vite's dev transforms); use `npm run preview` or the e2e suite for it.
- Planner preference: remux > native > wasm > ffmpeg for audio/video, remux > wasm > native >
  ffmpeg for images, then cheapest. The runner tries candidates in order and falls through when one fails.
- Two TypeScript programs: `tsconfig.app.json` (DOM lib) and `tsconfig.worker.json` (WebWorker lib).
  Worker handler code compiles under both, so it must stay DOM-free. `tsconfig.node.json` covers
  tests and config files.

## Conventions

- Prettier (single quotes, 100 columns) and the ESLint flat config; `npm run lint` must pass with zero warnings.
- `import type` for type-only imports. `exactOptionalPropertyTypes` is on: spread optional fields
  conditionally (see `compact()` in `src/components/optionsSummary.ts`) rather than passing `undefined`.
- User-facing failures are `ConversionError`s with a specific message; the technical cause goes in `detail`.
- Every handler returns `warnings` for anything it dropped or altered (tracks, metadata, alpha, frames).
- Pure image code uses the structural `RgbaImage` type so it runs in Node tests; wrap with
  `toImageData()` only at browser API boundaries.
- Fixtures live in `fixtures/` (its README lists provenance). Unit tests read them from disk;
  synthetic test inputs come from `tests/support/`, which must stay independent of the code under test.
- Add a runtime dependency → add a row to `LICENSES.md` in the same change.
- Do not commit unless asked. Deploys run from GitHub Actions on `main` and `staging` (see `docs/DEPLOYMENT.md`).
- This project is independent of the current brobertiello.com site, which is being replaced. Do not
  couple to its repo, pipeline, or design; only avoid its droplet ports (see `docs/DECISIONS.md` D1).
