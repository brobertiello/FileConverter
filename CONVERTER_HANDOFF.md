# Handoff: Client-Side File Converter

> Purpose of this document: give Claude Code everything it needs to start building without re-deriving decisions. Research summary, locked decisions, constraints, architecture, and open questions are all here. Where something is a recommendation rather than a decision, it's labeled.

---

## 1. Project in one paragraph

A single-page web app that converts files between formats **entirely in the browser**. No file bytes ever leave the device — no uploads, no server-side processing, no telemetry. Inspired by PortalRunner's "I Made the Ultimate File Converter" (convert.to.it) and VERT.sh. v1 covers the highest-demand conversions across **images, audio, and video**; documents are deferred. This is a **portfolio project** — polish and a credible privacy story matter as much as format breadth.

## 2. Locked decisions

| Decision                         | Value                                                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Processing                       | 100% client-side. No network fallback for conversion, ever.                                                                                      |
| v1 scope                         | Images, audio, video. Trivial text/data formats are optional cheap wins. Documents (PDF/DOCX) are **v2**.                                        |
| Frontend                         | React + TypeScript + Vite + **Framer Motion**                                                                                                    |
| Hosting                          | Brandon's DigitalOcean droplet, Nginx, Docker, GitLab CI/CD (existing infra for brobertiello.com). Nginx must serve the COOP/COEP headers in §7. |
| License                          | **AGPL-3.0** for the project (see §8 for why a non-commercial license isn't viable).                                                             |
| Legally murky capabilities       | Ship them, but behind a single **`legalGate`** config so they can be switched off in one place without touching handlers.                        |
| Failure mode for oversized files | Fail loudly and explain. Never fall back to a server.                                                                                            |

## 3. Non-negotiable constraints

1. **No file bytes over the network.** Enforce with a strict CSP: `connect-src 'self'` (only needed for lazy-loading WASM from same origin). If WASM is bundled locally, `connect-src 'none'` is even better. This is a verifiable trust signal — call it out in the UI.
2. **No analytics, no error reporting to third parties.** Portfolio credibility depends on the claim being literally true.
3. **All heavy work in Web Workers.** The main thread renders UI only.
4. **Magic-byte detection, not extensions.** Users upload mislabeled files constantly. Use the `file-type` package (browser build) and only fall back to the extension when detection fails.
5. **Runtime capability checks.** Browser support tables rot. Call `VideoEncoder.isConfigSupported()` / `AudioEncoder.isConfigSupported()` / `ImageDecoder.isTypeSupported()` at runtime and branch. Never hardcode "Safari can't do X."
6. **Must work on GitLab CI + Docker + Nginx** as the existing site does.

## 4. Architecture

### Handler registry (the core abstraction)

Model the app after convert.to.it's handler pattern. Every conversion path is a `FormatHandler`:

```ts
interface FormatHandler {
  id: string;                          // "jsquash-webp", "mediabunny-mp4", ...
  inputs: MimeType[];                  // what it can read
  outputs: MimeType[];                 // what it can write
  cost: 'trivial' | 'light' | 'heavy'; // drives lazy-loading + UI warnings
  license: 'MIT' | 'MPL' | 'LGPL' | 'GPL' | ...;
  legalGate?: 'hevc-encode' | 'aac-encode' | 'heic-encode'; // optional flag
  isSupported(): Promise<boolean>;     // runtime check (WebCodecs etc.)
  convert(input: Blob, opts: ConvertOptions, onProgress: (p: number) => void): Promise<Blob>;
}
```

A planner resolves `(inputMime, outputMime) → handler` by preference order:

1. **Remux** (container change, no re-encode) — lossless, ~100x faster
2. **Browser-native** (Canvas, Web Audio, WebCodecs) — hardware-accelerated
3. **Targeted WASM codec** (jSquash, libheif, lamejs) — small binaries
4. **ffmpeg.wasm** — the big hammer, last resort

Handlers are lazy-loaded on first use. The heavy ones (ffmpeg.wasm ~31MB, libheif ~2–3MB) show a download progress bar the first time.

### Pipeline

```
File drop → magic-byte detect → present valid targets → user picks target + options
  → planner picks handler → worker executes with progress → result Blob
  → preview + size delta → download (or ZIP for batch)
```

### Workers

- One worker pool (start with `navigator.hardwareConcurrency - 1`, cap at 4).
- Use **Comlink** to keep handler code ergonomic across the worker boundary.
- **OffscreenCanvas** for image work inside workers.
- For large video outputs, write to **OPFS** or stream via `showSaveFilePicker()` where available; fall back to an in-memory Blob elsewhere.

### State

Keep it small. Zustand or plain React context — a job queue (`pending → running → done | failed`) with per-job progress, options, and result. Framer Motion handles list add/remove, progress, and the drop-zone states.

## 5. v1 format matrix

Legend: **N** = browser-native, **W** = WASM library, **F** = ffmpeg.wasm fallback only, **–** = not in v1.

### Images

| Format       | In  | Out | How                                                                                | Notes                                                                                     |
| ------------ | --- | --- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| JPEG         | N   | N/W | Canvas, or `@jsquash/jpeg` (mozjpeg) for quality control                           | Warn when source has alpha                                                                |
| PNG          | N   | N/W | Canvas, `@jsquash/oxipng` for real optimization                                    |                                                                                           |
| WebP         | N   | N/W | `@jsquash/webp`                                                                    |                                                                                           |
| AVIF         | N   | W   | `@jsquash/avif`                                                                    | Encode is slow — warn on large images                                                     |
| GIF (static) | N   | W   | frame decode via `ImageDecoder`; encode via `gifenc` or similar                    | Animated GIF in/out is stretch goal                                                       |
| BMP          | N   | N   | Canvas                                                                             |                                                                                           |
| HEIC/HEIF    | W   | –   | **`heic-to`** (tracks current libheif). Safari 17+ decodes natively — check first. | #1 demand driver. Handle Live Photo pairs (the .MOV sidecar) gracefully — just ignore it. |
| SVG → raster | N   | n/a | Render to Canvas at user-chosen size; `resvg-wasm` if fidelity complaints appear   | Raster → SVG is **not** offered (tracing is a different product)                          |
| ICO          | N   | W   | Small multi-size encoder                                                           | Offer preset sizes                                                                        |
| TIFF         | W   | –   | `UTIF.js` or magick-wasm, decode-only                                              | Low priority; include if cheap                                                            |

Common options: quality slider (lossy), resize (max width/height or percentage), strip/keep metadata toggle.

### Audio

| Format                | In  | Out | How                                                                                              | Notes                                                |
| --------------------- | --- | --- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| MP3                   | N   | W   | Decode via `decodeAudioData`; **encode via `lamejs`** (no WebCodecs MP3 encoder exists anywhere) | Patents expired — fully clear                        |
| WAV                   | N   | N   | Write header + PCM by hand (zero deps)                                                           |                                                      |
| FLAC                  | N   | W   | `libflacjs` or ffmpeg.wasm                                                                       |                                                      |
| AAC / M4A             | N   | N*  | WebCodecs AudioEncoder where present; `legalGate: 'aac-encode'`                                  | *Absent in Firefox and desktop Linux — runtime check |
| Opus / OGG            | N   | N   | WebCodecs, broadly supported                                                                     | Good royalty-free default                            |
| AIFF                  | N   | N   | Header write                                                                                     |                                                      |
| Video → audio extract | N   | —   | mediabunny demux → audio handler                                                                 | Covers MP4→MP3, the #1 audio request                 |

Common options: bitrate (CBR/VBR presets), sample rate, mono/stereo. **Preserve tags and album art** through the pipeline where the target supports them.

### Video

| Format         | In  | Out | How                                                             | Notes                                                               |
| -------------- | --- | --- | --------------------------------------------------------------- | ------------------------------------------------------------------- |
| MP4 (H.264)    | N   | N   | **mediabunny** + WebCodecs                                      | Universal target                                                    |
| MOV            | N   | N   | mediabunny remux → MP4 when stream is already H.264             | Lossless and fast — the flagship "MOV→MP4" path. Preserve rotation. |
| WebM (VP8/VP9) | N   | N   | mediabunny + WebCodecs                                          | Royalty-free alternative                                            |
| AV1            | N*  | N*  | WebCodecs; software encode via ffmpeg.wasm is too slow to offer | *Decode weak on older Apple hardware                                |
| MP4 (H.265)    | N*  | N*  | WebCodecs; `legalGate: 'hevc-encode'` on the encode side        |                                                                     |
| MKV            | F   | –   | ffmpeg.wasm decode only; remux to MP4                           | No JS MKV muxer. Warn that extra audio/subtitle tracks are dropped. |
| AVI            | F   | –   | ffmpeg.wasm                                                     | Legacy codecs may need full transcode                               |
| Video → GIF    | N   | W   | WebCodecs frame extraction → GIF encoder                        | Cap duration/resolution; warn about size                            |

Common options: resolution presets, target bitrate or quality, trim (start/end) as a stretch goal.

**ffmpeg.wasm** (`@ffmpeg/ffmpeg` + `@ffmpeg/core-mt`) is loaded only when the planner can't find another route. It requires cross-origin isolation (§7) and loads the whole file into memory, so gate it with a size check (recommend refusing above ~500MB and warning above ~200MB — tune after testing).

### Cheap extras if there's time

ZIP/GZIP (`fflate`, also used for batch download), JSON/CSV/YAML, SRT↔VTT.

## 6. Metadata policy (defaults)

The Canvas API silently strips all metadata and converts to sRGB — this is the source of the classic "rotated image" bug and color shifts. Handle it deliberately.

| Property                  | Default                                                      | Implementation                                                                                    |
| ------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| EXIF orientation          | **Apply, then strip**                                        | Read with `exifr`, rotate pixels before encoding                                                  |
| EXIF GPS                  | **Strip**                                                    | Privacy — never carry through without opt-in                                                      |
| Other EXIF (camera, date) | User toggle, default strip                                   | Re-attach with a small EXIF writer (verify `piexifjs` maintenance or write minimal APP1 injector) |
| ICC profile               | Preserve if target supports; else convert to sRGB and say so | jSquash codecs can carry ICC; Canvas can't                                                        |
| Alpha → JPEG              | Warn, fill with white (user-selectable)                      |                                                                                                   |
| Animation → static target | Warn, take first frame                                       |                                                                                                   |
| Audio tags / album art    | **Preserve**                                                 | Read/write via mediabunny metadata or `music-metadata-browser`                                    |
| Video rotation, tracks    | Preserve on remux; warn on transcode                         |                                                                                                   |

Expose one global "Privacy: strip all metadata" toggle in the UI that overrides everything to strip.

## 7. Hosting and headers

Multithreaded WASM needs `SharedArrayBuffer`, which needs cross-origin isolation. Nginx config for the site block:

```nginx
add_header Cross-Origin-Opener-Policy "same-origin" always;
add_header Cross-Origin-Embedder-Policy "require-corp" always;
add_header Cross-Origin-Resource-Policy "same-origin" always;
add_header Content-Security-Policy "default-src 'self'; connect-src 'self'; worker-src 'self' blob:; img-src 'self' blob: data:; media-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'" always;
```

Consequences to plan for:

- **Every third-party resource must send CORP headers or it will be blocked.** Simplest answer: self-host everything, including fonts and all WASM binaries. No CDNs.
- Verify at runtime with `crossOriginIsolated === true` and degrade to single-threaded `@ffmpeg/core` if false.
- Serve `.wasm` with `Content-Type: application/wasm` and long cache headers (content-hashed filenames).
- Consider a PWA manifest + service worker so the tool works offline after first load — a strong trust signal.

## 8. Licensing and the legal gate

**Not legal advice — Brandon should sanity-check this section.**

- Bundling a GPL ffmpeg build (x264/x265) makes the distributed work GPL-licensed. **A non-commercial clause cannot be attached** — it's incompatible with GPL terms. AGPL-3.0 is the strongest copyleft that's still GPL-compatible, and it's what VERT uses. It doesn't forbid commercial use, but it requires anyone deploying a modified version to publish source, which is the practical deterrent for a portfolio project.
- Alternative if Brandon prefers a permissive license: use the **LGPL** ffmpeg.wasm core (no x264/x265) and rely on WebCodecs for H.264 output. This loses nothing on the WebCodecs path.
- **Patent-murky capabilities** (not license issues — patent issues): HEVC encode, AAC encode, HEIC encode. Ship them, but every such handler declares a `legalGate` key, and a single `config/legal.ts` decides whether each gate is open. Turning one off hides the option in the UI and makes the planner skip it. This satisfies "capabilities exist, can be locked out later."
- Royalty-free formats (WebP, AVIF, PNG, Opus, MP3, VP9, AV1) should be the **default outputs** the UI nudges toward.
- Include a `LICENSES.md` listing every bundled library and its license. Users and future employers will look.

## 9. UX requirements

- Drop zone + click to browse + paste. Multi-file from the start.
- After detection, show the file's real type (not the extension) and a list of valid targets. If extension ≠ detected type, say so.
- Per-file options drawer; a "apply to all" for batch.
- Progress with phase labels ("Loading encoder…", "Converting…") — heavy handlers can take a while and silence reads as a hang.
- Result card: before/after size, delta %, preview (image thumbnail, audio waveform or player, video first frame), download.
- Batch: "Download all" → ZIP via `fflate`.
- Persistent, visible trust line: "Nothing leaves your device. Check the Network tab." Link to a short "How this works" page.
- Errors are specific: "This file is 1.4GB — too large to convert in your browser's memory" not "Conversion failed."
- Framer Motion: drop-zone hover state, job cards entering/leaving, progress bars, result reveal. Keep it tasteful; this is a tool.
- Mobile: works, but warn on large files (iOS memory limits are much tighter than desktop).

## 10. Performance and limits to design around

- **WebCodecs first.** On the same convert-and-resize job, mediabunny hit ~804 fps vs ~12 fps for ffmpeg.wasm. Treat ffmpeg.wasm as the exception path.
- **Remux detection.** Inspect codec with mediabunny before deciding to transcode. MOV→MP4 with an H.264 stream should never re-encode.
- **Memory.** ffmpeg.wasm is bounded by the 4GB wasm32 ceiling and needs the whole file resident. mediabunny streams (peaks <200MB on a 10GB file). Size checks apply only to the ffmpeg path.
- **Lazy-load everything heavy** and cache it (service worker or just HTTP caching).
- **AVIF encode and video→GIF** are the slow CPU-bound cases on the "native" path — give them progress and a warning above a resolution threshold.

## 11. Testing

- A `fixtures/` folder with one small sample per format, including: a HEIC with EXIF orientation ≠ 1, a HEIC Live Photo pair, a PNG with alpha, a P3-tagged JPEG, a MOV with rotation metadata, an MKV with two audio tracks, a mislabeled file (PNG named `.jpg`), an MP3 with album art.
- Unit-test the planner (input/output → expected handler) and magic-byte detection.
- Playwright smoke test per category that runs a conversion and asserts a non-empty output Blob of the right MIME type. Run in Chromium at minimum; WebKit if feasible.
- A "capabilities" debug page that dumps every runtime `isConfigSupported` result — useful for bug reports and for the portfolio write-up.

## 12. Suggested repo layout

```
src/
  app/            React shell, routes, theme
  components/     DropZone, JobCard, OptionsDrawer, ResultCard, TrustBanner
  core/
    detect.ts     magic-byte detection
    planner.ts    (in, out) → handler
    registry.ts   handler registration
    worker/       pool + Comlink bridge
  handlers/
    image/        jsquash-*, heic, svg, gif
    audio/        native, lamejs, flac, webcodecs
    video/        mediabunny, ffmpeg
  config/
    legal.ts      legalGate switches
    limits.ts     size thresholds
fixtures/
public/wasm/      self-hosted binaries
```

## 13. Open questions for Claude Code to confirm before building

1. Project name and domain (subdomain of brobertiello.com? the reserved `app.` slot?).
2. Whether to ship ffmpeg.wasm GPL core (AGPL project) or LGPL core (opens the door to a permissive license). Default: **GPL core + AGPL-3.0**, per §8.
3. Size thresholds in `limits.ts` — start with the §5 numbers and tune against real hardware.
4. Whether animated GIF/WebP in and out is v1 or v2. Default: v2.
5. Design direction — Brandon has a personal site; match its visual language or go standalone?

## 14. Key references

- convert.to.it — github.com/p2r3/convert (GPL-2.0; handler architecture to mirror)
- VERT — github.com/VERT-sh/VERT (AGPL-3.0; Svelte; UX reference)
- mediabunny — github.com/Vanilagy/mediabunny (MPL-2.0; docs at mediabunny.dev)
- jSquash — github.com/jamsinclair/jSquash (image codecs)
- heic-to — npm `heic-to` (libheif WASM, maintained)
- ffmpeg.wasm — github.com/ffmpegwasm/ffmpeg.wasm
- lamejs — npm `lamejs` (MP3 encode)
- fflate — github.com/101arrowz/fflate
- file-type — github.com/sindresorhus/file-type (magic bytes)
- exifr — github.com/MikeKovarik/exifr
- WebCodecs spec + MDN compatibility tables — verify at runtime regardless
