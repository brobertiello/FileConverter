# Development plan

Derived from `CONVERTER_HANDOFF.md`. Phases are ordered by user demand and by how much each one
de-risks the next: images first (HEIC is the #1 request and the codec libraries are small),
then the flagship MOV → MP4 remux, then audio on top of the same mediabunny plumbing, then the
ffmpeg.wasm escape hatch, then polish and launch. Each phase ends with something deployable.

## Phase 0 — Scaffold and walking skeleton ✅

- Repo, tooling, CI, Docker, nginx headers, docs.
- Core contracts, registry, planner, detection, worker pool, job store, minimal UI.
- One native handler (canvas) proving the whole pipeline in a real browser via Playwright.

## Phase 1 — Images ✅ (2026-09-02)

Shipped

- `image-codecs` handler over a shared pipeline (`src/handlers/image/shared/`): MozJPEG, lodepng +
  oxipng, libwebp, libaom AVIF, gifenc GIF, hand-written BMP and multi-size ICO writers; decoders
  for JPEG/PNG/WebP/AVIF (raw via jSquash or managed via the browser), HEIC/HEIF (libheif-js),
  TIFF (UTIF), GIF/BMP/ICO (browser). Lanczos resizing via @jsquash/resize.
- `svg-raster` handler on the main thread (browser SVG engine), with a chosen render width.
- Metadata policy implemented end to end with a hand-rolled EXIF rewriter and container
  readers/writers: orientation baked in, GPS and thumbnail removed, ICC carried through for
  JPEG/PNG/WebP, honest warnings for everything else.
- Planner prefers WASM codecs over the canvas for images; canvas remains the fallback.
- UX: per-file options drawer (quality, lossless, effort, resize, background, metadata + GPS
  opt-in, ICO sizes, SVG width) with "apply to all", global "Strip all metadata" switch, cancel,
  "Download all" as ZIP, Live Photo sidecar notice, result dimensions, indeterminate progress.
- Router with a "How it works" page and a capabilities page that probes both the main thread
  and a worker.
- Fixture generator (`npm run fixtures`) and an e2e suite covering every format and the policy.

Deferred from the original phase 1 list

- Byte-level download progress for codec chunks (Vite's dynamic imports do not expose it; the
  ffmpeg phase will fetch by URL and can report it).
- Real iPhone HEIC samples with orientation ≠ 1 and a Live Photo pair for manual QA
  (see `fixtures/README.md`).
- AVIF/GIF/BMP/ICO cannot carry EXIF/ICC in this implementation; the pipeline says so.

## Phase 2 — Video ✅ (2026-09-02)

Shipped

- `mediabunny-remux` (strategy `remux`): MP4, MOV, WebM and MKV in and out with packets copied
  as they are, rotation flag and all tracks preserved. It declines when a re-encode would be
  needed, so the planner falls through to the transcode handler.
- `mediabunny-transcode` (strategy `native`): WebCodecs decode → encode when the codec, size,
  quality, frame rate, or rotation must change. Codec per container (H.264, H.265 behind
  `hevc-encode`, VP8/VP9/AV1), quality presets or an explicit bitrate, resize in display space,
  frame-rate cap, trim. Audio is copied when the container can hold it, else re-encoded to the
  first encodable codec the container accepts (AAC behind `aac-encode`, Opus, ...), else dropped
  with a warning. Every encoder is probed at plan time with `canEncodeVideo`/`canEncodeAudio`.
- `video-gif`: frames through mediabunny's `CanvasSink`, quantised with gifenc; fps, trim, and
  width options, capped by `gifMaxSeconds`/`gifMaxWidth`.
- Large outputs stream into the Origin Private File System (chunked `StreamTarget`) instead of
  memory when the browser allows it; small ones stay in memory with fast-start MP4.
- Container tags are stripped by default and kept with "Keep metadata".
- UI: video options (codec, re-encode toggle with quality/bitrate/fps, resize, trim), GIF options,
  inline `<video>` preview, duration, and the handler that produced the result on the card.
  Sensible default targets per input (MOV/MKV/WebM → MP4, MP4 → WebM, HEIC → JPEG, ...).
- Video fixtures generated in the browser through mediabunny (`npm run fixtures`); seven Playwright
  scenarios including the rotated MOV → MP4 remux, re-encodes, trim, rotated resize, and GIF.

Deferred

- `showSaveFilePicker` streaming (needs a user gesture on the main thread); OPFS covers Chrome
  and Firefox, Safari falls back to memory.
- Per-frame progress for remuxes is mediabunny's own progress fraction; encoder download progress
  does not apply (no WASM on this path).
- AVI and other containers mediabunny cannot demux wait for the ffmpeg phase.
- Cancelling a remux leaves a partial OPFS file until the next page load purges it.

## Phase 3 — Audio ✅ (2026-09-02)

Shipped

- Inputs: MP3, WAV, FLAC, M4A/AAC, OGG (Vorbis), Opus, AIFF, plus the audio track of MP4, MOV,
  WebM and MKV. Outputs: MP3, WAV, FLAC, M4A, AAC (ADTS), Opus (Ogg), AIFF.
- `mediabunny-audio-remux` copies packets when the target implies the source codec (MP4 → M4A,
  WebM → .opus, WAV → WAV/AIFF at native depth); `mediabunny-audio` decodes and re-encodes
  otherwise: AAC and Opus through WebCodecs, MP3 through `@mediabunny/mp3-encoder` (LAME), FLAC
  through a FLAC encoder written in TypeScript for this project (no browser has a native one),
  PCM for WAV/AIFF at 16/24-bit or 32-bit float. A pure, unit-tested planner decides per file;
  the `aac-encode` gate applies to M4A/AAC output.
- Tags and album art are kept by default (the handoff's audio policy) and dropped with "Strip
  everything" or the privacy switch; they travel through mediabunny's tag support (ID3, MP4
  ilst, Vorbis comments, FLAC, ID3-in-WAV).
- AIFF is bridged through WAV in both directions with a small pure module.
- Options: bitrate presets, sample rate, channels, PCM format, trim. Sensible defaults
  (WAV → MP3, everything else → MP3, MP3 → WAV).
- Audio fixtures generated in the browser (WAV, tagged WAV with cover art, M4A, Opus, AIFF) and
  through the app (MP3, FLAC); nine Playwright scenarios including a lossless check that decodes
  the FLAC output back to the source samples.

Deferred

- Variable-bitrate MP3: mediabunny's Conversion API does not expose `bitrateMode`; CBR only.
- Vorbis output (no encoder in WebCodecs); OGG input is decode-only.
- AIFF tags (no standard place for them); the app says so.

## Phase 4 — ffmpeg.wasm fallback and limits (done 2026-09-02)

Goal: cover AVI/WMV/FLV/MPEG/3GP/OGV/WMA inputs and any pair no lighter handler can do, without
weakening the "fails loudly" rule.

- `ffmpeg-wasm` handler (`strategy: 'ffmpeg'`, a main-thread orchestrator over
  `@ffmpeg/ffmpeg`'s own worker), loaded only when planned. Both cores are content-hashed Vite
  assets: `@ffmpeg/core-mt` when `crossOriginIsolated`, `@ffmpeg/core` otherwise, with download
  progress for the ~32 MB core.
- Size gate from `limits.ts` before any load (warn > 200 MB, refuse > 500 MB), a pure
  `buildFfmpegArgs` with unit tests, cancel through `terminate()`, and an AVI fixture the app
  generates itself.
- GPL core kept (D30); `LICENSES.md` lists the bundled libraries from the core's configure line.

Acceptance met: AVI → MP4/MP3/GIF and WAV → OGG run in CI; oversize files are refused before the
core loads. The thresholds still want tuning on real hardware (open question 3).

## Phase 5 — Polish and launch (code done 2026-09-03; droplet steps pending)

- Design pass on the standalone dark look (D36): design-system classes, status pills, grouped
  options drawer, format hints, mobile header, focus rings, skip link, live region, reduced
  motion; large-file notice on phones.
- PWA: manifest and icons (rendered by `tests/generate/make-icons.spec.ts`), service worker with
  cache-on-use for codec chunks and the ffmpeg cores (D32), update notice, offline e2e.
- Playwright: WebKit runs the smoke tests tagged `@webkit` in CI next to the full Chromium suite.
- Performance notes in `docs/PERFORMANCE.md`.
- Deploy: everything up to the droplet is prepared (image, nginx, workflow, checklist in
  `docs/DEPLOYMENT.md`). Brandon runs the droplet steps and flips `DEPLOY_ENABLED`; the first push
  to `staging` then deploys.

## Post-phase-5 UI round (2026-09-03)

Header reduced to Convert and About; About page with the interactive format map (D38); the
options drawer's metadata select replaced by the properties panel with per-property switches,
fed by a worker-side probe (D37).

## Cheap extras (any time)

ZIP/GZIP via `fflate` (already a dependency), JSON/CSV/YAML, SRT ↔ VTT.

## Definition of done for v1

- Every "In/Out" cell in the handoff's v1 matrix is either implemented or explicitly marked v2 in the UI.
- Zero non-GET, zero cross-origin requests during any conversion (asserted by Playwright).
- Every failure the user can see names the cause and the fix.
- `npm run check` and the Playwright suite pass in CI; the deployed site reports
  `crossOriginIsolated === true`.

## Open questions (updated)

1. _(resolved 2026-09-03)_ **Name and domain.** "Convert" at `convert.brobertiello.com` (D33).
2. **GPL vs LGPL ffmpeg core.** Default stays GPL core + AGPL-3.0 (as the handoff recommends).
3. **Size thresholds.** Starting values are in `src/config/limits.ts` (ffmpeg warns at 200 MB
   and refuses at 500 MB); tune during phase 5 QA on real hardware.
4. **Animated GIF/WebP.** Defaulting to v2; the pipeline warns and keeps the first frame.
5. _(resolved 2026-09-03)_ **Design direction.** Standalone dark look, polished in phase 5 (D36);
   revisit only if the new site's visual language calls for it.
6. _(resolved 2026-09-03)_ **Legal gate defaults.** HEVC and AAC encode on, HEIC encode off (D34).
7. _(resolved 2026-09-02)_ **Repo home.** Independent private GitHub repo with its own GitHub
   Actions pipeline, deployed to the shared droplet; see `docs/DECISIONS.md` D1.

## Phase 6 — Beyond direct conversions ✅ (2026-09-03)

Shipped

- `animated-video`: animated GIF → MP4/WebM/MKV/MOV with per-frame delays, a repeat count or a
  minimum length, transparency flattened onto a colour, even frame sizes. Frames come from
  `ImageDecoder` where the browser has it and from gifuct-js (with pure disposal-aware
  compositing) elsewhere; `gif-walk.ts` feeds the probe and the plan without decoding.
- `audio-video`: audio → video with a still picture (cover art by default, a colour, or a picture
  attached in the drawer), fit modes (contain, cover, blurred fill), frame presets, an optional
  title overlay; audio copied when the container can hold it, re-encoded otherwise; trim.
- `video-frames`: video → one frame at a chosen time (PNG, JPEG, WebP), and behind the
  experimental switch a contact sheet (grid, filmstrip or column; timestamps; header; exact or
  keyframe-only sampling).
- `audio-image` (experimental): audio → waveform (filled, mirrored, bars, outline; mixed or
  stacked channels; colours; transparent background) or spectrogram (window, colour map, log
  axis) as PNG, JPEG, WebP, and SVG for the waveform. Streaming peaks, a small FFT, pure
  rasterisers, all unit-tested.
- `image-sequence` (experimental): several image jobs folded into one ("Combine N images into a
  video"), ordered by natural name, EXIF capture time or as added; timelapse (fps) or slideshow
  (seconds per image, optional dissolve); fit; frame presets; out as video or animated GIF.
- Foundations: the experimental switch (persisted, re-plans idle jobs), `job.attachment`,
  sequence jobs (`job.parts`, `accepts: 'sequence'`), target lists led by the input's category,
  audio-only MP4/MOV re-classified as M4A by the probe, properties rows for every new pair.
- Tests: 167 unit tests; Playwright scenarios for GIF → WebM, video → PNG and a contact sheet,
  audio → WebM/MP4 with cover art, an attached picture and a copied AAC stream, audio → PNG/SVG/
  spectrogram, and images → WebM and GIF.

Deferred (see `docs/ROADMAP.md`)

- Animated WebP/APNG inputs and outputs, mute/rotate/crop/normalise options, two-hop plans,
  more formats (JPEG XL, QOI, PSD, SRT/VTT), PDF, a visualiser for audio → video, concat, speed
  change, burn-in subtitles, drawer previews, drag ordering of sequences.
