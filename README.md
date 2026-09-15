# Convert

Convert images, audio, and video between formats **entirely in your browser**. No uploads, no
server-side processing, no telemetry. File bytes never leave your device, and the Content
Security Policy makes that claim verifiable in the Network tab.

Inspired by [convert.to.it](https://github.com/p2r3/convert) and [VERT](https://github.com/VERT-sh/VERT).
A portfolio project by Brandon Robertiello. Free software under the AGPL-3.0.

> "Convert" is a working name. Naming and domain are open question 1 in `CONVERTER_HANDOFF.md`.

## Status

Phases 1 to 3 are complete.

- **Images**: JPEG, PNG, WebP, AVIF, GIF, BMP, TIFF, HEIC/HEIF, ICO and SVG in; JPEG, PNG, WebP,
  AVIF, GIF, BMP and ICO out, with quality/effort/resize options and a privacy-first metadata
  policy (orientation baked in, GPS and thumbnails removed, colour profiles carried through).
- **Video**: MP4, MOV, WebM and MKV in and out. Streams are copied without re-encoding whenever
  the target container can hold them (MOV → MP4 takes seconds, losslessly); otherwise WebCodecs
  re-encodes with a chosen codec, quality, size, frame rate, and trim. Video → GIF too.
- **Audio**: MP3, WAV, FLAC, M4A/AAC, OGG, Opus and AIFF in, plus the audio of any video; MP3,
  WAV, FLAC, M4A, AAC, Opus and AIFF out, with tags and album art kept by default. MP3 comes from
  LAME, FLAC from an encoder written for this project, AAC and Opus from WebCodecs.
- **Fallback**: ffmpeg.wasm, self-hosted and fetched only when needed, covers AVI, WMV, FLV,
  MPEG, 3GP, OGV and WMA inputs, OGG Vorbis and AVI outputs, and any pair the lighter engines
  decline. Files above 500 MB are refused before the core even loads.
- **Beyond format swaps**: animated GIF → video (frames keep their timing, with a repeat
  count), audio → video with a still picture (the cover art by default, or a picture you attach),
  and video → a single frame at a chosen time. Behind the **Experimental** switch: video → contact
  sheet, audio → waveform or spectrogram picture (PNG, JPEG, WebP, SVG), and a set of images →
  timelapse, slideshow or animated GIF. `docs/ROADMAP.md` lists what could come next.
- Batch download as ZIP, and a help panel with three tabs: how it works, a format map, and
  what this device can do.

- **A workbench, not a form**: the queue is a table (tick rows to convert or combine just
  those; change the target inline) and the panel beside it inspects the selected file. On
  phones the same things open as bottom sheets.
- **You see the file before you convert it**: a thumbnail on every row and, in the inspector,
  the picture, a poster frame with the browser's own video player, or the cover art or
  waveform with an audio player. Every target names the engine that would do it ("MP4 ·
  stream copy", "WebP · built-in codec"), and a plan line says what will happen and, once the
  device has been measured, roughly how long it takes.
- **Limits are checked first**: a file the fallback converter would refuse, a picture too big
  to decode, a missing track or a codec this browser cannot decode is flagged on its row and
  kept out of "Convert all" instead of failing after the fact; caps that only trim the output
  (GIF length, animation repeats) are noted up front. A memory meter in the header shows what
  the tab is using, converters included, where the browser reports it.
- **Properties, not settings**: each file is probed when added, and the inspector shows every
  property (transparency, EXIF, location, colour profile, tags, album art, tracks…) as it is in
  the file and as it will be in the result, with a switch wherever there is a choice and an eye
  that unfolds the metadata itself (EXIF fields, GPS position, profile name, tags, the cover
  art).
- **Capabilities that mean something**: the This device tab describes this machine (cores,
  memory, GPU, storage, isolation), says what that means for conversions, and can measure the
  native and WebAssembly encode speed on demand.
- **A format map** in the Formats tab: pick a format and everything it can become lights up,
  with the engine that does the work, which formats the experimental switch would add, and
  the target a dropped file would land on.
- **Works offline** after the first visit: a service worker keeps the app shell and every codec
  it has used, so the PWA installs to a phone or desktop and converts with no connection at all.

Engine timings are in `docs/PERFORMANCE.md`. Deployment to convert.brobertiello.com is prepared and waits on the droplet steps in
`docs/DEPLOYMENT.md`.

## Stack

React 19 · TypeScript 5.9 · Vite 8 · Tailwind 4 · Motion (Framer Motion) · React Router ·
Zustand · Comlink · file-type · fflate. Image codecs: jSquash (MozJPEG, libwebp, libaom,
lodepng + oxipng, resize), libheif-js, UTIF, gifenc. Video and audio: mediabunny over WebCodecs,
plus `@mediabunny/mp3-encoder` (LAME) and an in-house FLAC encoder. ffmpeg.wasm (`@ffmpeg/ffmpeg` with the
GPL cores) is the last resort.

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
| `npm run samples`           | Regenerate the hand-testing pack in `samples/` (bigger, richer files; see its README)   |
| `npm run format`            | Prettier over the repo                                                                  |
| `docker compose up --build` | Production-like container with the real nginx headers on http://localhost:3000          |

## Project layout

```
src/
  app/            React shell: header, queue, side panel or sheets
  pages/          the queue (ConvertPage) and the help tabs (HowItWorks, Capabilities)
  components/     Header, DropZone, JobRow, Inspector, OptionsDrawer, PropertiesPanel, HelpPanel, FormatMap, Sheet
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
    video/
      shared/     inspect, plan (pure), convert (mediabunny Conversion), gif, OPFS output sink
      mediabunny/ remux and transcode handlers
      gif/        video → GIF handler
    audio/
      shared/     plan (pure), convert (mediabunny Conversion), AIFF ↔ WAV bridge
      flac/       the TypeScript FLAC encoder and its mediabunny registration
      mediabunny/ copy and encode handlers
  config/
    legal.ts      legalGate switches for patent-murky capabilities
    limits.ts     size thresholds and pool sizing
  store/jobs.ts   Zustand job queue, settings, notices
  types/          hand-written declarations for gifenc and libheif-js
docs/             development plan, architecture, decisions, deployment
fixtures/         tiny committed samples for the tests (see its README); tests/generate regenerates them
samples/          a hand-testing pack of realistic pictures, sounds and clips; tests/samples regenerates it
tests/e2e/        Playwright suites; tests/support holds the TIFF and ICC builders
nginx/            container nginx config with COOP/COEP/CSP
deploy/           droplet host nginx configs and compose files used by CI
```

## How it works

1. A dropped file is identified by its bytes, not its name. Mismatches are shown, not hidden.
2. The planner lists every target reachable from that type and ranks handlers. For images,
   targeted WASM codecs beat the browser canvas; for audio and video, hardware-accelerated
   WebCodecs comes first; ffmpeg.wasm is the last resort, and its 32 MB core loads only then.
3. A worker lazily loads the chosen handler, runs it with phase-labelled progress, and returns a Blob.
   Loaded chunks are cached by the service worker, so the next time they are there offline.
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
