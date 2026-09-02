# Convert

Convert images, audio, and video between formats **entirely in your browser**. No uploads, no
server-side processing, no telemetry. File bytes never leave your device, and the Content
Security Policy makes that claim verifiable in the Network tab.

Inspired by [convert.to.it](https://github.com/p2r3/convert) and [VERT](https://github.com/VERT-sh/VERT).
A portfolio project by Brandon Robertiello. Free software under the AGPL-3.0.

> "Convert" is a working name. Naming and domain are open question 1 in `CONVERTER_HANDOFF.md`.

## Status

Phase 1 (images) is complete. JPEG, PNG, WebP, AVIF, GIF, BMP, TIFF, HEIC/HEIF, ICO and SVG go
in; JPEG, PNG, WebP, AVIF, GIF, BMP and ICO come out, with quality/effort/resize options, a
privacy-first metadata policy (orientation baked in, GPS and thumbnails removed, colour profiles
carried through), batch download as ZIP, and a capabilities page. Audio and video are next; see
`docs/DEVELOPMENT_PLAN.md`.

## Stack

React 19 · TypeScript 5.9 · Vite 8 · Tailwind 4 · Motion (Framer Motion) · React Router ·
Zustand · Comlink · file-type · fflate. Image codecs: jSquash (MozJPEG, libwebp, libaom,
lodepng + oxipng, resize), libheif-js, UTIF, gifenc. Later phases add WebCodecs, mediabunny,
and ffmpeg.wasm.

## Getting started

```bash
npm install
npm run dev
```

| Script                      | What it does                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------- |
| `npm run dev`               | Vite dev server on http://localhost:5173 with cross-origin isolation headers            |
| `npm run check`             | Lint, typecheck, and unit tests in one go                                               |
| `npm run build`             | Typecheck, then a production build into `dist/`                                         |
| `npm run preview`           | Serve `dist/` on http://localhost:4173 with the same headers                            |
| `npm test`                  | Vitest unit tests (`src/**/*.test.ts`)                                                  |
| `npm run test:e2e`          | Playwright tests against the production build (`npx playwright install chromium` first) |
| `npm run fixtures`          | Regenerate the committed image fixtures through a real browser                          |
| `npm run format`            | Prettier over the repo                                                                  |
| `docker compose up --build` | Production-like container with the real nginx headers on http://localhost:3000          |

## Project layout

```
src/
  app/            React shell and routes
  pages/          Convert, How it works, Capabilities
  components/     DropZone, JobList, JobCard, OptionsDrawer, PrivacySwitch, TrustBanner
  core/
    detect.ts     magic-byte detection (+ SVG sniff, extension fallback)
    formats.ts    canonical format table and MIME normalisation
    planner.ts    (input, output) → ordered handler candidates; valid targets
    registry.ts   handler manifests
    run.ts        main-thread orchestration: detect → plan → worker (or main) → result; cancel
    download.ts   single and ZIP downloads
    capabilities.ts  runtime probes (WebCodecs, canvas encoders, isolation)
    errors.ts     ConversionError and its serialisable form
    worker/       pool, worker entry, worker API contract
  handlers/
    index.ts      worker-safe handler manifests
    main.ts       main-thread-only handlers (SVG) plus the combined list
    image/
      shared/     the image pipeline: decode, orientation, resize, encoders/, metadata/
      codecs/     the jSquash/libheif/UTIF handler
      canvas/     browser-canvas fallback handler
      svg/        SVG rasteriser (main thread)
  config/
    legal.ts      legalGate switches for patent-murky capabilities
    limits.ts     size thresholds and pool sizing
  store/jobs.ts   Zustand job queue, settings, notices
  types/          hand-written declarations for gifenc and libheif-js
docs/             development plan, architecture, decisions, deployment
fixtures/         committed samples (see its README); tests/generate regenerates them
tests/e2e/        Playwright suites; tests/support holds the TIFF and ICC builders
nginx/            container nginx config with COOP/COEP/CSP
deploy/           droplet host nginx configs and compose files used by CI
public/wasm/      self-hosted WASM binaries loaded by URL at runtime (ffmpeg, later)
```

## How it works

1. A dropped file is identified by its bytes, not its name. Mismatches are shown, not hidden.
2. The planner lists every target reachable from that type and ranks handlers. For images,
   targeted WASM codecs beat the browser canvas; for audio and video, hardware-accelerated
   WebCodecs will come first; ffmpeg.wasm is always the last resort.
3. A worker lazily loads the chosen handler, runs it with phase-labelled progress, and returns a Blob.
4. The result card shows size before and after, dimensions, a preview, any warnings, and a download.

`docs/ARCHITECTURE.md` has the details, including the image pipeline, the metadata policy and the
legal gate.

## What makes the privacy claim true

- The production CSP is `connect-src 'self'`: the page cannot open a connection to any other origin.
- No analytics and no third-party error reporting, by policy and by CSP.
- Cross-origin isolation (`COOP`/`COEP`) means every asset is self-hosted; nothing loads from a CDN.
- The e2e suite asserts that no non-GET or cross-origin request happens during a conversion.
- The source is public under the AGPL-3.0, so anyone can check.

## Deployment

GitHub Actions runs the checks on every push, then on `main` and `staging` builds a Docker image,
pushes it to the repo's container registry, and deploys it to the droplet over SSH.
See `docs/DEPLOYMENT.md`.

## License

AGPL-3.0-only. Third-party licenses are listed in `LICENSES.md`.
