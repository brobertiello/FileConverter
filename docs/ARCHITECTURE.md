# Architecture

Companion to `CONVERTER_HANDOFF.md` §4. This describes what is built and the shape later
phases must keep.

## Overview

```
main thread                                   worker (one per pool slot)
──────────────────────────────────────        ─────────────────────────────────────
DropZone ──▶ addFiles()                       HandlerRegistry (worker-safe manifests)
              │ Live Photo sidecar filter      │
              │ detectType()  magic bytes      │
              │ validTargets() planner         │
              ▼                                │
           Job store (Zustand)                 │
              │ user picks target + options    │
              ▼                                │
           runJob() ──resolveCandidates()──▶ pool.start(api) ──▶ api.isSupported(id, pair)
              │  (runsOn: 'main' handlers      │              api.convert(id, input, out, opts, progress)
              │   run here instead)            │                │ manifest.load()  ← dynamic import, cached
              │                                │                ▼
              │                                │              FormatHandler.convert() → Blob
              ◀──────── WorkerOutcome ─────────┘
           result card → object URL → download (or "Download all" → ZIP)
```

## The handler model

Three layers, all in `src/core/types.ts`:

- **`HandlerMeta`**: id, label, category, inputs, outputs, `strategy`, `cost`, `license`, optional
  `legalGate`, optional `runsOn`, optional `experimental` (offered only while the switch is on)
  and `accepts` (`'file'`, the default, or `'sequence'` for handlers that take an ordered set of
  images). Pure data.
- **`HandlerManifest`** = meta + `probe?(pair)` + `load()`. Lives in `manifest.ts`, imported on
  the main thread through `src/handlers/index.ts` (worker-safe) or `src/handlers/main.ts`
  (main-thread only). `probe` must be cheap (a `typeof` check, a `VideoEncoder.isConfigSupported`,
  a 1×1 canvas encode) because it runs before any download.
- **`FormatHandler`** = meta + `isSupported(pair)` + `convert(input, output, options, onProgress)`.
  Lives in `handler.ts` and is only reached through `manifest.load()`, so codec WASM never enters
  the main bundle. Vite splits every codec into its own lazily fetched chunk.

Differences from the handoff's sketch, all deliberate: `convert` receives the target MIME
(handlers usually serve several outputs), `isSupported` takes the pair (capability is
per-codec, not per-handler), `strategy` is separate from `cost` (the planner sorts on strategy;
cost drives UI warnings), and results carry `warnings` and `dimensions`.

Handler code compiles under both `tsconfig.app.json` (DOM lib) and `tsconfig.worker.json`
(WebWorker lib). If a worker handler reaches for `document` or `Image`, the worker typecheck
fails, which is the intended guard. The one main-thread handler (`svg-raster`) is listed only in
`src/handlers/main.ts`, which worker code never imports, so its DOM use is invisible to that
program.

## Planner (`src/core/planner.ts`)

- `planCandidates(registry, pair)`: pure and synchronous. Filters by pair and open legal gates,
  sorts by strategy, then cost, then id.
- The strategy order depends on the media category. Audio and video: remux > native > wasm >
  ffmpeg, because WebCodecs is hardware-accelerated. Images: remux > **wasm > native** > ffmpeg,
  because MozJPEG/oxipng/libwebp/libavif beat the canvas on size and quality controls and are the
  only path that can carry ICC and EXIF; the speed gap at image sizes is negligible.
- `resolveCandidates`: runs the cheap probes and returns the survivors in order.
- `validTargets(registry, input)`: every reachable output, royalty-free formats first.
- The runner (`src/core/run.ts`) asks each candidate for its definitive `isSupported`, then
  converts; on failure it falls through to the next candidate unless the error is `too-large` or
  `cancelled`. A codec that rejects a file is therefore not fatal as long as the canvas can read it.

## Workers (`src/core/worker/`)

- `pool.ts`: `min(4, max(1, hardwareConcurrency - 1))` module workers, spawned lazily, reused.
  Every call races against the slot's failure promise so an out-of-memory worker rejects instead
  of hanging; the dead worker is terminated and replaced. `start()` returns a handle whose
  `cancel()` terminates the worker: WASM cannot be interrupted, so the slot is thrown away.
- `convert.worker.ts`: exposes `ConvertWorkerApi` through Comlink, caches loaded handlers,
  returns errors as data (`WorkerOutcome`), and can dump its own capability probe.
- Blobs cross the boundary by structured clone, which browsers implement as a cheap reference.
  Large results should move to OPFS or `showSaveFilePicker` streams (phase 2) rather than a Blob.
- ffmpeg.wasm does not use the pool: `@ffmpeg/ffmpeg` spawns its own module worker (bundled
  through `src/handlers/ffmpeg/ffmpeg.worker.ts`) and its multithreading is internal (pthreads
  over SharedArrayBuffer), so its handler is a main-thread orchestrator; see the ffmpeg section.

## The image pipeline (`src/handlers/image/shared/`)

Every codec-based image conversion goes through `pipeline.ts`:

```
bytes → readImageMetadata (EXIF, ICC, orientation, GPS?, animated?)
      → decodeImage      managed: createImageBitmap (browser applies orientation, converts to sRGB)
                         raw:     jSquash decoder (pixels untouched, so the ICC still applies)
                         HEIC:    libheif (irot/imir applied); TIFF: UTIF
      → applyOrientation (raw and TIFF paths only)
      → resize           @jsquash/resize Lanczos3, canvas fallback
      → alpha policy     flatten onto background (JPEG, BMP), 1-bit (GIF), keep (PNG, WebP, AVIF, ICO)
      → encodeImage      MozJPEG · lodepng+oxipng · libwebp · libaom · gifenc · BMP/ICO writers
      → metadata policy  EXIF rewritten (GPS out unless opted in, thumbnail out, orientation = 1),
                         ICC re-attached only when the pixels are still in its colour space
```

The `raw` road is taken only when the source has an ICC profile _and_ the target (JPEG, PNG,
WebP) can carry it; otherwise the browser's colour-managed decode is simpler and correct. Every
compromise (flattened alpha, first frame only, profile converted to sRGB, EXIF dropped by a
format that cannot hold it, GPS removed) is reported in `warnings`.

`metadata/` is hand-rolled on purpose: `exif.ts` parses the TIFF structure and rewrites it
entry-by-entry in the source byte order so values are copied verbatim and only offsets change.
That is what lets it drop the GPS IFD _and its bytes_ rather than leaving orphaned coordinates
behind, and drop the thumbnail IFD, which is often an un-rotated, un-cropped copy of the photo.
`jpeg.ts`, `png.ts`, `webp.ts`, and `heif.ts` read and write the container-specific homes for
EXIF and ICC (APP1/APP2 segments, eXIf/iCCP chunks, EXIF/ICCP RIFF chunks with a VP8X header,
`Exif` items and `colr` boxes).

## The video pipeline (`src/handlers/video/shared/`)

Everything container-related runs on mediabunny (MPL-2.0), which demuxes MP4/MOV/WebM/MKV, muxes
the same, and drives WebCodecs for decode and encode.

```
blob → inspect     codecs, stored frame size + rotation flag, decodability, duration
     → plan        pure: per track, copy or re-encode? which codec? what size/quality?
     → Conversion  mediabunny copies packets where the plan allows, re-encodes where it does not
     → sink        OPFS stream (≥ 64 MB inputs, when createWritable exists) or in-memory buffer
```

- `plan.ts` is where the product decisions live and is unit-tested: a copy is possible only when
  nothing was asked to change and the container can hold the codec (and, for containers without
  a rotation flag, the source is not rotated); codec preference per container; audio copied,
  re-encoded, or dropped, each with a warning; legal gates applied to H.265 and AAC.
- Two handlers share `convert.ts`: `mediabunny-remux` insists on a pure copy and throws
  `unsupported-here` otherwise, which makes the runner fall through to `mediabunny-transcode`.
  This keeps "remux beats everything" as a planner-visible fact instead of a hidden branch.
- Sizes are planned in display space: mediabunny applies the source rotation to frames before
  resizing, so "max width 720" refers to the picture the viewer sees. Copies keep the rotation
  flag; re-encodes get upright frames.
- Container tags are stripped by default (the metadata policy applied to video); "keep" passes
  them through.
- `gif.ts` iterates `CanvasSink` frames at the chosen fps and quantises each with gifenc.

## The audio pipeline (`src/handlers/audio/`)

Audio reuses the video plumbing (mediabunny `Input`, `Conversion`, the OPFS/memory sink) with
its own pure planner (`shared/plan.ts`): copy the packets when the target format implies the
source codec and nothing was asked to change; otherwise decode and re-encode with the codec the
target implies (MP3 for `.mp3`, AAC for M4A/ADTS, Opus for `.opus`, FLAC, PCM at a chosen depth
for WAV and AIFF). MP3-specific constraints (MPEG sample rates, two channels) are fixed up with
warnings. Video inputs contribute their primary audio track only.

Two encoders are registered with mediabunny as custom encoders: `@mediabunny/mp3-encoder` (LAME
in WASM, in its own nested worker) and `flac/stream-encoder.ts`, a FLAC encoder written for this
project because no browser exposes a native one through WebCodecs. It uses fixed predictors
(orders 0–4), Rice-coded residuals with a partition search, and left/side, right/side, mid/side
stereo decorrelation; no LPC, so output is a few percent larger than libFLAC's but fully
standard. Its unit test decodes every frame back with an independent reference decoder and
checks sync codes, CRC-8, CRC-16, and sample-exact reconstruction; the e2e test decodes the
app's FLAC output with the browser and compares it to the WAV source.

AIFF has no mediabunny support, so `shared/aiff.ts` rewrites AIFF ↔ WAV (byte order, the
80-bit extended sample rate, signed/unsigned 8-bit) before and after the conversion.

Tags and artwork are kept by default for audio (handoff §6) and stripped on request or by the
privacy switch; mediabunny reads and writes ID3, MP4 `ilst`, Vorbis comments, FLAC metadata,
and ID3-in-WAV.

## The ffmpeg fallback (`src/handlers/ffmpeg/`)

The last resort for audio and video (handoff §4): legacy containers nothing lighter reads (AVI,
WMV/ASF, FLV, MPEG-1/2, 3GP, OGV, WMA), any pair the lighter handlers decline at runtime, and the
outputs only ffmpeg writes here (OGG Vorbis, AVI).

- `args.ts` is a pure builder from `(inputName, output, options)` to an argv array, unit-tested:
  x264/x265 CRF from the quality slider, `-b:v` when a bitrate is set, scale expressions instead
  of absolute sizes (the source size is unknown without a probe), `-ss/-t` trims, palettegen
  GIFs, `-map_metadata` following the metadata policy, and the legal gates for H.265 and AAC.
- `core.ts` owns one `FFmpeg` instance per page. Both cores ship as content-hashed Vite assets
  (`?url` imports keep the core's `import.meta.url` semantics); the multithreaded one loads when
  `crossOriginIsolated`, the single-threaded one otherwise. The assets are streamed through the
  HTTP cache first so the "loading" phase shows real download progress.
- Two manifests share the handler (D35): `ffmpeg-wasm` for video inputs, which reach every
  output, and `ffmpeg-wasm-audio` for audio inputs, which reach only audio outputs.
- `handler.ts` gates on size before anything loads (refuse above 500 MB, warn above 200 MB),
  serialises jobs through a queue, writes the input into ffmpeg's in-memory FS, runs `exec`,
  reads the output back, and parses duration and output size from ffmpeg's own log. Cancelling
  calls `terminate()`, the only way to stop WASM; the next job loads a fresh instance.
- It is always a re-encode with conservative defaults (D31). Stream copies stay with mediabunny.
- Codec threads are capped (`-threads`, at most 4): the multithreaded core pre-spawns a fixed pool
  of 32 pthread workers, and ffmpeg asking for more from a blocked thread deadlocks it (D29). libvpx is the exception and always runs single-threaded, and only as VP8: its VP9 encoder
  crashes or hangs in this build whatever the thread count.
- The multithreaded core does not run under `npm run dev`: its pthread workers cannot import the
  core through Vite's dev transforms. Use `npm run preview` (or the e2e suite) to exercise ffmpeg.
- Debugging: set `localStorage['debug:ffmpeg'] = '1'` and ffmpeg's own log, plus the argv, is
  mirrored to the console. Failures always carry the last log lines in the error detail.

## The workbench (`src/app/App.tsx`)

One page in three parts (D53): a header that never changes shape (the mark, a privacy pill, the
memory meter, a "?"), the queue (`ConvertPage`: the toolbar with the batch actions, a strip for
more files, one `JobRow` per file with the "Becomes" dropdown inline, and a footer with the
credit, the experimental switch and the licence), and a side
panel. The panel shows the help (`HelpPanel`, three tabs driven by the routes `/how-it-works`,
`/formats` and `/capabilities`, so links, history and the PWA start URL behave) or the
`Inspector` for the selected row: the file itself (`SourcePreview`), what it is, the target with
the engine behind each choice (`TargetOptions`), the plan and the pre-flight checks
(`PlanChecks`), `OptionsDrawer`, `PropertiesPanel`, progress, and the result with its download.
Selection (`selectedId`) and the ticked rows (`checkedIds`, which scope Convert and Combine)
live in the jobs store; the device store (`src/store/device.ts`) holds what the browser says
about the machine, the opt-in speed measurement and the memory readings the header's
`MemoryMeter` shows. Below the `lg` breakpoint the panel becomes two bottom sheets (`Sheet`, a
native `<dialog>`), and rows become cards. Notices are toasts (`Toasts`).

Every dropdown is `Select` (`src/components/Select.tsx`): a button that opens a listbox portalled
into the nearest `<dialog>` or the body with fixed positioning (as the "i" tips are), with the
keyboard handling of a native menu plus groups (stacked, or as tabs with left and right arrows
between them), hints, colour dots, swatches and badges the native control cannot show.
`useTargetGroups` (`TargetOptions.tsx`) builds the target tabs for the row and the inspector,
one per kind with the upload's own first, from the same engine table the plan line uses; a kind
only the experimental switch reaches keeps a locked tab, its options disabled and tagged, found
through the planner the way the format map finds them (D56). The result's
name is `Job.outputName` (the "Save as" field, `NameField`) resolved by `savedName` in
`src/core/naming.ts` (pure, unit-tested) whenever a download link renders, never fixed when the
conversion ran (D55).

## Facts and properties (`src/core/facts.ts`, `src/core/probe.ts`)

After detection, `run.ts` asks a pool worker to probe the file (D37): images give alpha
presence, animation, EXIF, GPS, ICC, thumbnail and orientation from their headers; audio and video
give tracks, rotation, tags and artwork through mediabunny without decoding. The result lands on
the job as `facts`, including the read-only extras the eye button unfolds (EXIF fields, GPS,
ICC name, tag values, the cover image as a data URL). `describeProperties(facts, { target, options, stripAll, engine })` is pure
and unit-tested; the `PropertiesPanel` component renders its rows in the inspector and writes
the switches back through `toggleToOptions`. The help's `FormatMap` is built from the same
planner calls the converter uses.

## Previews, pre-flight and memory (`src/core/preview.ts`, `preflight.ts`, `memory.ts`)

Once the facts are in, the same pool worker makes the file's preview (D54): the browser's
decoder shrinks images while decoding (`createImageBitmap` with a resize), HEIC and TIFF go
through the app's decoders, video gives one keyframe near the start through mediabunny's
`CanvasSink`, audio gives its cover art or a waveform reduced by `PeakAccumulator`. The result
is a small WebP on the job (`preview`), shown by `Thumb` in rows and `SourcePreview` in the
inspector, which also points the browser's own `<video>` or `<audio>` at the file. Object URLs
for previews and files share the reference-counted helper results use.

`preflight(input)` is pure: given the pair, the options, the facts, the size, the planner's
candidate strategies and a few device facts, it says which engine will really run (a copy that
cannot copy falls through to the next candidate, exactly as the runner would), how (one line),
how long when the device has been measured (`estimates.ts`), and every limit the handlers would
only report after starting, as blocks, warnings and notes. `src/core/assess.ts` gathers the
inputs from a job; `usePreflight` and `useTargetEngines` feed rows, the inspector and the
"Becomes" options. Blocked jobs keep `status: 'ready'` but are not offered to Convert.

`memory.ts` reads what Chromium exposes (`measureUserAgentSpecificMemory` for the whole page
once cross-origin isolated, `performance.memory` for the tab's heap); the device store samples
on a timer and `MemoryMeter` renders the larger reading against the heap limit. Where the
browser reports nothing, the meter is not rendered.

## Offline (`src/sw/`)

A hand-written service worker (D32). `strategy.ts` is pure and unit-tested: which requests to
touch (same-origin GETs only), how to name the cache (a hash of the HTML shell, so each deploy
gets its own), and which shell assets to precache. `service.worker.ts` applies it: cache-first for
the immutable `/assets/` files (codec chunks and ffmpeg cores are cached on first use), network-first
navigations that fall back to the cached shell, stale-while-revalidate for the manifest and icons.
The Vite plugin in `vite.config.ts` builds it into `dist/sw.js` after the main bundle; `register.ts`
registers it in production only and posts a notice when a newer build has taken over.

## Detection (`src/core/detect.ts`)

`file-type` on the bytes → SVG text sniff → extension fallback, in that order. The result keeps
`claimedMime` and `extensionMismatch` so the UI can say "named like JPEG, but the bytes say PNG".
All MIME spellings normalise through `formats.ts` so handlers only ever see canonical values.
`addFiles` also drops the `.MOV` half of an iPhone Live Photo pair with a notice.

## State

`src/store/jobs.ts` is a flat list of `Job` records, a `settings` object (the privacy master
switch), and `notices`. Orchestration lives in `run.ts`, not in the store, so the store stays
trivially testable. Motion handles card enter/exit through `AnimatePresence`; object URLs are
memoised per Blob and revoked on unmount.

## Errors

`ConversionError(code, message, detail)` is the only error type users see. `message` is specific
and human ("This image is 9000×9000 (81 megapixels), more than a browser can decode reliably");
`detail` carries the technical cause for the debug view. `serializeError` turns anything into
`SerializedError` at the worker boundary.

## Metadata policy (handoff §6)

| Property               | Default                                              | Implementation                                                                           |
| ---------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| EXIF orientation       | apply, then strip                                    | browser decode applies it; raw/TIFF paths use `orientation.ts`; output tag is reset to 1 |
| EXIF GPS               | strip                                                | `rewriteExif` drops the GPS IFD unless `keepGps`, and warns that it did                  |
| Other EXIF             | user toggle, default strip                           | `metadata: 'keep'` per file; header switch forces strip for every file                   |
| Thumbnail (IFD1)       | always strip                                         | never written back                                                                       |
| ICC profile            | preserve if the target supports it, else sRGB + warn | raw decode + re-attach for JPEG/PNG/WebP; managed decode elsewhere                       |
| Alpha → JPEG/BMP       | fill white (selectable), warn                        | `flattenAlpha`, only when the image actually has transparent pixels                      |
| Alpha → GIF            | 1-bit, warn if partial alpha existed                 | `binarizeAlpha`                                                                          |
| Animation → static     | first frame, warn                                    | container sniff (`acTL`, VP8X flag, GIF extensions, `avis` brand)                        |
| Audio tags / art       | preserve                                             | mediabunny metadata (phase 3)                                                            |
| Video rotation, tracks | preserve on remux, warn on transcode                 | mediabunny (phase 2)                                                                     |

## Legal gate (`src/config/legal.ts`)

Handlers for HEVC, AAC, or HEIC encoding declare `legalGate`. `isGateOpen` is consulted only in
the planner, so closing a gate removes the target from the UI and from planning with no handler
changes. Defaults: HEVC and AAC open, HEIC encode closed (no encoder ships; libheif is decode-only).

## Headers and CSP (handoff §7)

`nginx/isolation-headers.conf` sets COOP `same-origin`, COEP `require-corp`, CORP `same-origin`,
and a CSP whose `connect-src` is `'self'`. Consequences:

- every script, style, font, and WASM binary is self-hosted; CDNs would be blocked anyway
- `crossOriginIsolated` is true, so `SharedArrayBuffer` and multithreaded WASM work
- if isolation is ever lost (a proxy stripping headers), the trust line switches to
  "single-threaded" and the ffmpeg handler falls back to the single-threaded `@ffmpeg/core`
- SVG rasterisation goes through an `<img>` fed by a blob URL: scripts never run and external
  references cannot load, so a hostile SVG can neither execute nor phone home

The Vite dev and preview servers send the same COOP/COEP headers so behaviour matches locally.

## Testing

- Vitest (node): planner, detection, orientation maths, the EXIF rewriter, every container
  reader/writer, the BMP/ICO writers. Synthetic inputs are built by `tests/support/`, which is
  independent of the code under test.
- Playwright (Chromium; WebKit opt-in with `@webkit`): runs against `vite preview` of the real
  build. `tests/e2e/images.spec.ts` converts every fixture through the real UI and checks the
  output bytes (magic numbers, metadata, decoded pixels) as well as the warnings shown.
- Fixtures are generated by `npm run fixtures` (a Playwright run that uses the browser's own
  encoders plus this repo's metadata writers) and committed; see `fixtures/README.md`.

## Beyond direct conversions

Five handlers make something new rather than swapping containers (D46). They share three pieces:

- **`src/handlers/video/shared/compose.ts`**: a video the app draws itself. It picks the codec the
  way a transcode would (`chooseVideoCodec` over the container's codecs and `canEncodeVideo`),
  paints frames on an `OffscreenCanvas` and feeds them to mediabunny's `CanvasSource` with explicit
  timestamps and durations, writing through the same OPFS-or-memory sink as every other video.
- **`ConvertInput.attachment` and `ConvertInput.parts`**: a companion picture (audio → video) and
  an ordered image sequence (images → video). Both come from the job (`attachment`, `parts`) and
  cross the worker boundary as Blobs.
- **The experimental switch**: `settings.experimental` (persisted in `localStorage`) reaches the
  planner as `PlannerOptions.experimental`; `isOffered` is the one place that decides whether a
  handler is on the table (gate open, experiment allowed, right kind of input). Flipping it
  re-plans idle jobs.

The handlers:

- `animated-video` (`video/shared/animated.ts`): GIF frames through `image/shared/animation.ts`
  (WebCodecs `ImageDecoder` where present, gifuct-js with pure disposal-aware compositing
  otherwise), delays kept per frame, repeat count or minimum length, flattened onto a colour.
  `image/shared/gif-walk.ts` reads frame count, delays and loop count without decoding, for the
  probe and the plan.
- `audio-video` (`video/shared/still.ts`): a still picture (cover art, colour or attachment) at
  two frames a second, audio copied packet by packet (`EncodedAudioPacketSource`) when the
  container accepts the codec, else decoded and re-encoded (`AudioSampleSink` →
  `AudioSampleSource`). Video frames and audio are interleaved in time so the muxer never buffers
  a whole track.
- `video-frames` (`video/shared/frames.ts`): one frame at a time through `CanvasSink`, or a
  contact sheet (grid, row or column, timestamps, header, exact or keyframe-only sampling), out
  through the shared image encoders.
- `audio-image` (`audio/shared/picture.ts`, experimental): PCM streams through
  `PeakAccumulator` or `SpectrogramAccumulator` (`peaks.ts`, with `fft.ts`), then the pure
  rasterisers in `render.ts` or the SVG writer.
- `image-sequence` (`video/shared/sequence.ts`, experimental): images decoded one at a time
  through the image pipeline, ordered by natural name, EXIF capture time or as added, painted as
  a timelapse or a slideshow (with an optional dissolve), out as video or an animated GIF.

An MP4 or MOV whose probe finds no video track is re-classified as M4A (`probeJob` in
`core/run.ts`), so it gets audio targets and the still-picture path rather than a remux.

## Known gaps

- Cancelling a main-thread (SVG) conversion only discards the result; the draw itself finishes.
- Heavy handler downloads are reported only as the `loading` phase with no byte progress.
- Image output is always an in-memory Blob; video output streams to OPFS only above 64 MB and
  only where workers have `createWritable` (not Safari). `showSaveFilePicker` is not wired.
- Animated WebP and APNG inputs keep their first frame (GIF can become a video); animated WebP
  and APNG output is on the roadmap.
- Audio-only WebM and MKV are still planned as video (there is no audio MIME for them yet).
