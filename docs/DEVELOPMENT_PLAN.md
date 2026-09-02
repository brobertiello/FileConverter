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

## Phase 2 — Video

Goal: the flagship MOV → MP4 remux, plus WebCodecs transcodes and video → GIF.

- `mediabunny-remux`: container change without re-encode when the codec is already valid for the
  target (H.264/HEVC/AAC in MOV → MP4; VP9/Opus in MKV/WebM → WebM). Preserve rotation and all
  tracks; warn about anything dropped.
- `mediabunny-transcode`: WebCodecs decode → encode for MP4 (H.264, HEVC behind `hevc-encode`),
  WebM (VP8/VP9/AV1). Resolution presets, bitrate/quality, and trim as a stretch goal. Probe every
  codec with `isConfigSupported` at plan time.
- `video-gif`: frame extraction via WebCodecs → `gifenc` (already a dependency), capped by
  `gifMaxSeconds`/`gifMaxWidth`.
- Output path for large files: OPFS or `showSaveFilePicker` streaming when available, Blob otherwise.
- Dedicated progress by decoded frames; phase labels for demux/decode/encode/mux.

Dependencies: `mediabunny`.

Acceptance: the rotated MOV fixture remuxes to MP4 in well under real time and plays upright;
a transcode to WebM works in Chromium; MKV with two audio tracks warns before dropping one.

## Phase 3 — Audio

Goal: every audio row, with tags preserved, plus video → audio extraction.

- `wav-writer`, `aiff-writer` (hand-written headers, zero deps) fed by `decodeAudioData` or
  mediabunny's audio decode.
- `mp3-encode` via `@mediabunny/mp3-encoder` (LAME WASM, maintained) rather than the unmaintained
  `lamejs`; CBR/VBR presets.
- `webcodecs-audio`: Opus (royalty-free default), AAC/M4A behind `aac-encode`, FLAC where
  `AudioEncoder` supports it; ffmpeg fallback for FLAC elsewhere.
- Tag and album-art preservation through mediabunny metadata; `music-metadata` if reading needs more.
- Video → audio: mediabunny demux feeding the audio handlers (covers MP4 → MP3).

Dependencies: `@mediabunny/mp3-encoder`, possibly `music-metadata`.

Acceptance: MP3 with album art → FLAC keeps the art; WAV → Opus and → MP3 work in Firefox and
Chromium; MP4 → MP3 works; sample-rate and channel options are honoured.

## Phase 4 — ffmpeg.wasm fallback and limits

Goal: cover MKV/AVI inputs and any pair no lighter handler can do, without weakening the
"fails loudly" rule.

- `ffmpeg` handler with `strategy: 'ffmpeg'`, loaded only when planned, from `public/wasm/`
  (`@ffmpeg/core-mt`, single-threaded `@ffmpeg/core` when `crossOriginIsolated` is false).
- Dedicated worker, size gate from `limits.ts` (warn > 200 MB, refuse > 500 MB, tune on real
  hardware), download progress for the ~30 MB core.
- Decide GPL vs LGPL core for real (open question 2) and finish `LICENSES.md`.

Acceptance: AVI → MP4 and MKV → MP4 work; a 1 GB file is refused with the specific size message
before any load starts; `LICENSES.md` matches `package.json`.

## Phase 5 — Polish and launch

- Design pass (standalone for now; align with the new site's visual language when it exists),
  mobile layout and memory warnings, keyboard and screen-reader pass.
- PWA manifest + service worker for offline use after first load.
- Full fixture set and a Playwright matrix per category, WebKit where feasible.
- Performance notes for the portfolio write-up (mediabunny vs ffmpeg numbers on the same job).
- DNS, cert, first staging deploy, then production at convert.brobertiello.com.

## Cheap extras (any time)

ZIP/GZIP via `fflate` (already a dependency), JSON/CSV/YAML, SRT ↔ VTT.

## Definition of done for v1

- Every "In/Out" cell in the handoff's v1 matrix is either implemented or explicitly marked v2 in the UI.
- Zero non-GET, zero cross-origin requests during any conversion (asserted by Playwright).
- Every failure the user can see names the cause and the fix.
- `npm run check` and the Playwright suite pass in CI; the deployed site reports
  `crossOriginIsolated === true`.

## Open questions (updated)

1. **Name and domain.** `app.` is already taken by the habit tracker; `convert.brobertiello.com`
   is wired into the deploy files as the proposal. Product name still needed ("Convert" is a placeholder).
2. **GPL vs LGPL ffmpeg core.** Default stays GPL core + AGPL-3.0 (as the handoff recommends).
3. **Size thresholds.** Starting values are in `src/config/limits.ts`; tune in phase 4.
4. **Animated GIF/WebP.** Defaulting to v2; the pipeline warns and keeps the first frame.
5. **Design direction.** Standalone for now (the current site is being replaced); revisit when the
   new site's visual language exists. Tailwind keeps either path cheap.
6. **Legal gate defaults.** HEVC and AAC encode are on, HEIC encode off. Confirm.
7. _(resolved 2026-09-02)_ **Repo home.** Independent private GitHub repo with its own GitHub
   Actions pipeline, deployed to the shared droplet; see `docs/DECISIONS.md` D1.
