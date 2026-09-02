# Development plan

Derived from `CONVERTER_HANDOFF.md`. Phases are ordered by user demand and by how much each one
de-risks the next: images first (HEIC is the #1 request and the codec libraries are small),
then the flagship MOV → MP4 remux, then audio on top of the same mediabunny plumbing, then the
ffmpeg.wasm escape hatch, then polish and launch. Each phase ends with something deployable.

## Phase 0 — Scaffold and walking skeleton ✅

- Repo, tooling, CI, Docker, nginx headers, docs.
- Core contracts, registry, planner, detection, worker pool, job store, minimal UI.
- One native handler (canvas) proving the whole pipeline in a real browser via Playwright.

## Phase 1 — Images

Goal: every image row in the handoff matrix, with the metadata policy and the core UX in place.

Handlers

- `jsquash-jpeg` (mozjpeg, quality slider), `jsquash-png` + `jsquash-oxipng` (real optimisation),
  `jsquash-webp`, `jsquash-avif` (slow: warn above `slowImageMegapixels`). Add `@jsquash/resize`
  for quality resizing instead of canvas scaling.
- `heic-decode` via `heic-to`; probe native HEIC decode first (Safari 17+). Ignore Live Photo
  `.MOV` sidecars when both are dropped together.
- `svg-raster`: render at a user-chosen size. This needs the main thread (`<img>` + canvas) unless
  `resvg-wasm` is adopted; decide when the first fidelity complaint arrives.
- `ico-encode` with preset sizes; `gif-encode` (static) via `gifenc`; `tiff-decode` via UTIF if cheap.
- EXIF policy: `exifr` for orientation and GPS stripping; minimal APP1 writer for "keep" mode.

UX

- Options drawer per file (quality, resize, background fill, metadata) with "apply to all".
- Batch "Download all" as ZIP via `fflate`.
- Cancellation (AbortSignal through Comlink) and download-progress for heavy handler chunks.
- Capabilities debug page (`/capabilities`) dumping `probeCapabilities()`; add a router (react-router).
- Global "Privacy: strip all metadata" toggle.

Dependencies to add: `@jsquash/jpeg @jsquash/png @jsquash/oxipng @jsquash/webp @jsquash/avif
@jsquash/resize heic-to exifr gifenc react-router-dom`, `utif` if TIFF makes the cut.

Acceptance: fixtures in `fixtures/README.md` (images section) all convert; the P3 JPEG keeps its
profile through jSquash; the rotated HEIC comes out upright; PNG → JPEG warns about alpha;
Playwright covers HEIC → JPEG and PNG → WebP.

## Phase 2 — Video

Goal: the flagship MOV → MP4 remux, plus WebCodecs transcodes and video → GIF.

- `mediabunny-remux`: container change without re-encode when the codec is already valid for the
  target (H.264/HEVC/AAC in MOV → MP4; VP9/Opus in MKV/WebM → WebM). Preserve rotation and all
  tracks; warn about anything dropped.
- `mediabunny-transcode`: WebCodecs decode → encode for MP4 (H.264, HEVC behind `hevc-encode`),
  WebM (VP8/VP9/AV1). Resolution presets, bitrate/quality, and trim as a stretch goal. Probe every
  codec with `isConfigSupported` at plan time.
- `video-gif`: frame extraction via WebCodecs → `gifenc`, capped by `gifMaxSeconds`/`gifMaxWidth`.
- Output path for large files: OPFS or `showSaveFilePicker` streaming when available, Blob otherwise.
- Dedicated progress by decoded frames; phase labels for demux/decode/encode/mux.

Dependencies: `mediabunny`, `gifenc`.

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

- Design pass (open question 5: match brobertiello.com or stand alone), mobile layout and
  memory warnings, keyboard and screen-reader pass.
- "How this works" page, the persistent trust line linking to it, PWA manifest + service worker
  for offline use after first load.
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
4. **Animated GIF/WebP.** Defaulting to v2; the canvas handler warns and keeps the first frame.
5. **Design direction.** Standalone for now (the current site is being replaced); revisit when the
   new site's visual language exists. Tailwind keeps either path cheap.
6. _(new)_ **Legal gate defaults.** HEVC and AAC encode are on, HEIC encode off. Confirm.
7. _(resolved 2026-09-02)_ **Repo home.** Independent private GitHub repo with its own GitHub
   Actions pipeline, deployed to the shared droplet; see `docs/DECISIONS.md` D1.
