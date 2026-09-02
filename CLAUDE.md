# CLAUDE.md

Client-side file converter (images, audio, video). React 19 + TypeScript + Vite 8; every
conversion runs in the browser. `CONVERTER_HANDOFF.md` is the full brief; `docs/` holds the
development plan, architecture notes, decision log, and deployment guide.

## Commands

- `npm run dev` — Vite on http://localhost:5173, serving COOP/COEP so `crossOriginIsolated` is true
- `npm run check` — lint + typecheck + unit tests. Run it before calling any task done.
- `npm run build` — typecheck, then production build into `dist/`
- `npm test` / `npm run test:watch` — Vitest, node environment; tests sit next to code as `*.test.ts`
- `npm run test:e2e` — Playwright smoke tests against the production build (`npx playwright install chromium` once)
- `docker compose up --build` — production-like container on http://localhost:3000 with the real nginx headers

## Non-negotiables (handoff §3)

1. No file bytes leave the device. No network fallback, no analytics, no third-party error reporting.
   The CSP in `nginx/isolation-headers.conf` enforces `connect-src 'self'`; never loosen it.
2. All conversion work runs in Web Workers (`src/core/worker/`). The main thread renders UI and runs cheap probes only.
3. Detect types by magic bytes (`src/core/detect.ts`), never by extension alone.
4. Runtime capability checks only. Never hardcode "browser X can't do Y"; probe through `src/core/capabilities.ts`.
5. Patent-murky capabilities (HEVC, AAC, HEIC encode) declare a `legalGate` on the handler and are switched in `src/config/legal.ts`.
6. Oversized or impossible inputs fail loudly with a specific `ConversionError` message. Never fall back to a server.
7. Everything is self-hosted. COEP `require-corp` blocks cross-origin resources anyway, so no CDNs, ever.

## Architecture in one breath

`File` → `detectType` → `validTargets` (planner over the `HandlerRegistry`) → user picks a target →
`runJob` → `WorkerPool` → the worker lazily `load()`s the handler module → `FormatHandler.convert` →
result Blob → download.

- Add a converter: create `src/handlers/<category>/<name>/{manifest.ts,handler.ts}` and add the
  manifest to `src/handlers/index.ts`. Manifests are light (metadata plus a cheap `probe`);
  `handler.ts` is only ever imported through `manifest.load()` inside a worker.
- Planner preference: remux > native > wasm > ffmpeg, then cheapest. The runner tries candidates in
  order and falls through when one fails.
- Two TypeScript programs: `tsconfig.app.json` (DOM lib) and `tsconfig.worker.json` (WebWorker lib).
  Handler code compiles under both, so it must stay DOM-free.

## Conventions

- Prettier (single quotes, 100 columns) and the ESLint flat config; `npm run lint` must pass with zero warnings.
- `import type` for type-only imports. `exactOptionalPropertyTypes` is on: spread optional fields
  conditionally rather than passing `undefined`.
- User-facing failures are `ConversionError`s with a specific message; the technical cause goes in `detail`.
- Every handler returns `warnings` for anything it dropped or altered (tracks, metadata, alpha, frames).
- Fixtures live in `fixtures/` (its README lists the required set). Unit tests read them from disk.
- Do not commit unless asked. Deploys run from GitHub Actions on `main` and `staging` (see `docs/DEPLOYMENT.md`).
- This project is independent of the current brobertiello.com site, which is being replaced. Do not
  couple to its repo, pipeline, or design; only avoid its droplet ports (see `docs/DECISIONS.md` D1).
