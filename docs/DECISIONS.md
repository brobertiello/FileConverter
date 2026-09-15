# Decision log

Short records of choices that are not obvious from the code. Locked decisions from
`CONVERTER_HANDOFF.md` §2 are not repeated here. Newest at the bottom.

## D1 — Independent repo, GitHub Actions, self-contained droplet deploy

The current brobertiello.com site (a GitLab-deployed monorepo) is outdated and will be replaced
by a new site with a different architecture and design. The future shape is one droplet hosting
several subdomains, each in its own GitHub repo, independently deployable. This project is
therefore built standalone: its own private GitHub repo, its own workflow, its own droplet
directory (`~/sites/convert`), its own host nginx file, and images in its own GitHub Container
Registry. The only coupling to the old site is port allocation: 3003/3013 avoid its
3000–3002/3010–3012, and `convert.` avoids its `app.` subdomain. Integration with the new site
comes later, ideally by moving TLS and routing to a shared edge proxy (see `docs/DEPLOYMENT.md`).

## D2 — TypeScript 5.9, not 7.0

TypeScript 7 (the native compiler) is the npm `latest`, but typescript-eslint and other tooling
still target the JavaScript API. Pinned to `~5.9.3`; revisit once `typescript-eslint` declares
support for 7.

## D3 — `motion` is the package name for Framer Motion

Framer Motion ships as `motion` (the `framer-motion` name is a legacy alias at the same
version). Import from `motion/react`.

## D4 — Tailwind 4 through the Vite plugin

Needs no config file and does not constrain the design direction, which is still open and will
eventually follow the new site's visual language. Component classes (`btn-primary`, `btn-ghost`)
are defined once in `src/index.css`.

## D5 — Handler interface refinements

Compared with the handoff sketch: `convert(input, output, options, onProgress)` takes the
target MIME; `isSupported(pair)` is per input/output pair; manifests (light) are separated from
handlers (lazy); `strategy` is a separate field from `cost` and is what the planner sorts on;
results carry `warnings`. See `docs/ARCHITECTURE.md`.

## D6 — Errors cross the worker boundary as data

`WorkerOutcome` is `{ ok, result } | { ok, error }`. Structured cloning drops class identity, so
throwing across Comlink would lose `code`. The pool still throws for genuine worker crashes.

## D7 — Two TypeScript programs (DOM vs WebWorker)

`lib.dom` and `lib.webworker` conflict when combined, so worker entry files compile under
`tsconfig.worker.json` and everything else under `tsconfig.app.json`. Shared code compiles under
both, which doubles as a guard against DOM use in handlers. Test files and config files compile
under `tsconfig.node.json`.

## D8 — Isolation headers live in the container's nginx

COOP/COEP/CORP/CSP are set by `nginx/isolation-headers.conf` inside the image, not by the
droplet's host nginx, so they ship with the build, are testable with `docker compose up`, and
cannot be lost by a host config edit. The host block must not use `add_header`. The deploy
workflow curls the live site and fails if the COEP header is missing.

## D9 — Playwright runs against the production build, in CI too

`vite preview` of `dist/` with the same COOP/COEP headers, so worker bundling and isolation are
tested as deployed. Chromium by default, on every push; WebKit tests are opt-in via the `@webkit`
tag. The smoke test also asserts that no non-GET or cross-origin request happens during a
conversion, which is the privacy claim in executable form.

## D10 — Object URLs are memoised per Blob, not created in effects

`eslint-plugin-react-hooks` v7 forbids synchronous `setState` in effects, and creating URLs in
`useMemo` is impure. A module-level `WeakMap<Blob, string>` keeps render idempotent; the URL is
revoked on unmount.

## D11 — Fixtures are committed

Small samples live in `fixtures/` and are read by unit tests from disk and uploaded by Playwright.
Keep each one as small as its purpose allows; never commit personal media.

## D12 — Legal gate defaults

`hevc-encode: true`, `aac-encode: true`, `heic-encode: false`. Recommendation only; Brandon
confirms (handoff §8 is explicitly not legal advice).

## D13 — ES-format module workers

`worker.format = 'es'` in Vite so handlers can be `import()`ed inside workers. Requires module
worker support (Chrome 80+, Safari 15+, Firefox 114+), which is a lower bar than WebCodecs anyway.

## D14 — Node 22 in the Docker build

Vite 8 requires Node 20.19+ or 22.12+, so the image builds on `node:22-alpine`. `.nvmrc` says 22.

## D15 — One workflow DAG, GHCR, and no long-lived credentials on the droplet

Tests, build, and deploy are one workflow so a deploy cannot outrun the tests. Images go to the
repo's own GitHub Container Registry and are pulled on the droplet with the job's short-lived
`GITHUB_TOKEN`, followed by `docker logout`. The only standing secrets are the SSH key, host, and
user; the droplet keeps no registry token.

## D16 — Planner strategy order is per media category

For images the order is remux > wasm > native > ffmpeg; for audio and video it stays
remux > native > wasm > ffmpeg. MozJPEG, oxipng, libwebp and libaom beat the browser canvas on
output size and quality controls, and only the codec path can carry ICC and EXIF; at image
sizes the speed difference is negligible. WebCodecs, by contrast, is hardware-accelerated and
orders of magnitude faster than any WASM codec, so native stays first for media. The canvas
handler remains the fallback for images when WASM cannot load or a codec rejects a file.

## D17 — SVG rasterises on the main thread

`svg-raster` is the one handler with `runsOn: 'main'`. No worker API can rasterise SVG with the
browser's fonts and fidelity, and the work is a single draw call, so it is the documented
exception to "all heavy work in workers". Its manifest lives in `src/handlers/main.ts`, which
worker code never imports, so its DOM use is invisible to the worker TypeScript program. The
SVG is fed to an `<img>` through a blob URL: scripts never run and the CSP blocks external
references. `resvg-wasm` stays an option if fidelity complaints arrive.

## D18 — Hand-rolled EXIF and container metadata code

`exifr` reads but cannot write; `piexifjs` is JPEG-only and unmaintained. The metadata policy
needs to _rewrite_ EXIF (drop the GPS IFD and its bytes, drop the thumbnail, reset the
orientation) and place EXIF/ICC into JPEG, PNG, and WebP containers, so
`src/handlers/image/shared/metadata/` implements the TIFF structure, JPEG segments, PNG chunks,
WebP RIFF chunks, and the HEIF boxes needed to lift EXIF and `colr` profiles. Entries are copied
byte-for-byte in the source byte order, which keeps the rewriter small and testable.

## D19 — libheif-js instead of heic-to

`heic-to` wraps a newer libheif but spawns its own blob-URL worker and only hands back an
`ImageBitmap` or a canvas-encoded Blob. `libheif-js` decodes synchronously inside our worker and
returns raw RGBA, which the pipeline needs to carry the P3 profile through. Its bundled build is
loaded as a lazily fetched 1.4 MB chunk. The wrapper's `is_primary()` references a helper that
Vite's re-bundling leaves undefined, so it is treated as a hint with `images[0]` as the fallback.

## D20 — Fixtures are generated by a Playwright run

`npm run fixtures` draws a test pattern in a real browser and writes it through the browser's
encoders plus this repo's own metadata writers, giving deterministic JPEG/PNG/WebP/GIF/BMP/ICO/
TIFF/SVG/AVIF samples with known pixels, orientation, GPS, and an ICC profile, without adding a
native image library to the toolchain. Real HEIC samples come from libheif's test data; iPhone
samples remain a manual QA item.

## D21 — mediabunny's Conversion API is the video engine

Remuxing, WebCodecs transcoding, trimming, rotation, and track selection all come from
mediabunny's `Conversion`, which copies packets unless something forces a re-encode. Two thin
handlers sit on top: `mediabunny-remux` (strategy `remux`) refuses anything that is not a pure
copy, so the planner's "remux first" preference stays visible and the runner falls through to
`mediabunny-transcode`. The product decisions (when a copy is allowed, codec preference per
container, what to do with audio the container cannot hold, legal gates) live in `plan.ts`,
which is pure and unit-tested against synthetic track descriptions.

## D22 — Large video output streams to the Origin Private File System

Inputs of 64 MB and above write through a chunked `StreamTarget` into an OPFS file inside the
worker, and the result is a disk-backed `File`, so a multi-gigabyte remux never has to fit in
memory. Browsers whose workers lack `createWritable` (Safari) fall back to an in-memory buffer.
Leftover files are purged on the next page load. `showSaveFilePicker` was left out because it
needs a user gesture on the main thread; it can be added later as a download option.

## D23 — Codec choice is an option, and legal gates apply to options too

"MP4 with H.265" is the same MIME type as "MP4 with H.264", so the codec is a per-file option
rather than a separate target. The `hevc-encode` and `aac-encode` gates therefore also govern
option values: a closed gate removes the codec from the drawer and makes the plan refuse it with
`legal-gate-closed`. Handler-level gates remain for whole capabilities (HEIC encode).

## D24 — Video sizes are planned in display space

mediabunny applies the source rotation to frames before resizing and interprets `width`/`height`
as the picture the viewer sees, and its `displayWidth`/`displayHeight` are post-rotation. The plan
therefore fits the displayed picture, re-encodes get upright frames, and copies keep the flag.
Learned from the Playwright run against the rotated MOV fixture, not from the docs.

## D25 — Per-format default targets

The first valid target (royalty-free, alphabetical) made a MOV default to GIF and a JPEG to
AVIF. `preferredTarget` in the planner now pre-selects what people usually want: MOV/MKV/WebM →
MP4, MP4 → WebM, HEIC → JPEG, SVG → PNG, PNG/JPEG → WebP. The full list is still one click away.

## D26 — A FLAC encoder written in TypeScript

No browser exposes a FLAC encoder through WebCodecs, and the WASM options either carry GPL
terms (`flac.wasm`) or ship as Emscripten UMD bundles whose file lookup fights the worker
bundling (`libflacjs`). FLAC's fixed-predictor subset is small: `src/handlers/audio/flac/
stream-encoder.ts` implements fixed predictors 0–4, Rice-coded residuals with a partition
search, stereo decorrelation, and the frame CRCs in a few hundred lines, and plugs into
mediabunny as a custom encoder so `Conversion` handles the container, tags and artwork. Output is
a few percent larger than libFLAC's (no LPC) but standard and lossless, which the unit test
proves with an independent reference decoder and the e2e test proves by decoding in the browser.

## D27 — Audio keeps tags by default

The handoff's metadata policy strips image and container metadata by default but preserves audio
tags and album art. The drawer therefore defaults to "Keep tags and artwork" for audio targets
and to "Strip" everywhere else; the privacy switch still overrides everything. AIFF has no
standard tag block, so it drops them and says so.

## D28 — AIFF is bridged through WAV

mediabunny reads and writes WAV but not AIFF. Rather than a third input path, AIFF input is
rewritten to WAV in memory (byte order, 80-bit sample rate, signed 8-bit) and AIFF output is a WAV
conversion rewritten afterwards. Both directions are pure functions with round-trip unit tests,
and every other option (rate, channels, depth, trim) comes for free.

## D29 — ffmpeg is orchestrated from the main thread

`@ffmpeg/ffmpeg` spawns its own module worker, and the multithreaded core adds pthread workers
under it. Wrapping that in a pool slot would nest a worker inside a worker for nothing, so the
handler is `runsOn: 'main'`: the main thread only shuffles bytes and messages while the work stays
off it. One instance per page and a job queue keep memory bounded; cancelling calls
`terminate()` (WASM cannot be interrupted) and the next job loads a fresh instance. The
multithreaded core pre-spawns a fixed pool of 32 pthread workers; ffmpeg's default `-threads auto`
asks for more on a many-core machine, and a worker spawned from an already blocked thread never
starts, which deadlocks the job after "Stream mapping". The handler therefore passes a small
`-threads` budget for decoders and encoders (at most 4, from the CPU count).

## D30 — Cores ship as hashed assets and stay GPL

The cores are imported with Vite `?url`, so they are content-hashed, cacheable for a year, and
still plain ESM files whose `import.meta.url` locates the `.wasm` and the pthread worker. Blob
URLs were rejected because the CSP keeps `script-src 'self'`; a CDN was never an option under
COEP `require-corp`. The GPL build (x264/x265) is kept: the project is AGPL-3.0, which is
compatible, and the fallback would be far less useful without H.264 output. Switching to the LGPL
core stays a one-line change if the project license ever needs to be permissive.

## D31 — The ffmpeg path is always a plain re-encode

ffmpeg could remux too, but every container it shares with mediabunny is already handled there
with a real copy-versus-re-encode plan. Keeping the fallback to "decode everything, encode with
conservative defaults" makes its outputs predictable (H.264 CRF 24 fast-start MP4, VP8/Opus WebM,
palette GIFs, LAME MP3, Vorbis OGG) and keeps the pure argument builder small enough to test
exhaustively. AV1 is refused outright (libaom is not in the core) and so is VP9: libvpx's VP9 encoder
crashes or hangs in this wasm build whatever the thread count, so WebM gets VP8 here, with a
warning. H.265 and AAC honour the same legal gates as everywhere else.

## D32 — Offline through a hand-written service worker

The app shell (index.html and the scripts and styles it references) is precached at install
under a cache named after the shell's content hash, so a deploy produces a fresh cache and the
old one is deleted on activation. Everything under `/assets/` is content hashed and immutable, so
it is served cache-first and cached on first use: codec chunks and the ffmpeg cores are cached
when a conversion needs them, never up front (65 MB of cores would be a poor welcome).
Navigations are network-first with the cached shell as the offline fallback, and the cached shell
keeps its COOP/COEP headers so `crossOriginIsolated` survives offline. No Workbox: the policy is
four functions in `src/sw/strategy.ts` with unit tests, and `src/sw/service.worker.ts` is built by
a small Vite plugin into `dist/sw.js`, because a service worker needs an unhashed root-scope URL.
The Playwright suites block service workers (their request mocks must stay in charge);
`pwa.spec.ts` opts back in and proves the app loads and converts with every request aborted.

## D33 — Name and domain

"Convert" at convert.brobertiello.com (Brandon, 2026-09-03): plain, descriptive, and already what
the deploy files assumed. The PWA manifest, titles and docs use it.

## D34 — Legal gate defaults confirmed

HEVC and AAC encode stay on, HEIC encode stays off (Brandon, 2026-09-03). Each is a one-line
switch in `src/config/legal.ts`.

## D35 — Two ffmpeg manifests, one handler

The planner pairs every input of a manifest with every output, so a single ffmpeg manifest
offered MP4 (and GIF) for an MP3 input, a job ffmpeg would refuse for want of a picture. The
manifest is split by input category: video inputs reach every output, audio inputs only the audio
ones. Both load the same handler module and the same core.

## D36 — Design stays standalone and dark

Brandon chose to polish the existing dark look rather than add a light theme or wait for the new
site's visual language (2026-09-03). The pass added a small design system in `src/index.css`
(button, field, card, pill and switch classes), status pills and phase progress on job cards, a
grouped options drawer, format hints on the empty state, a mobile header that no longer wraps,
keyboard focus rings, a skip link, live-region announcements and reduced-motion support.

## D37 — Files are probed, and the drawer shows properties, not settings

Brandon asked for the options to show what a file actually contains and what the result will
keep, with icons, and to make each metadata decision its own switch (2026-09-03). So every file
is inspected in a worker right after detection (`src/core/probe.ts`: container headers for
images, mediabunny's lazy reader for audio and video, nothing decoded) into `FileFacts`, and a
pure function (`describeProperties` in `src/core/facts.ts`) turns facts, target and options into
rows: transparency, animation, camera and date, location, colour profile, orientation, embedded
thumbnail, tags, album art, video, audio, subtitle tracks and rotation, each with a "before"
state, an "after" state and, where there is a choice, a switch. The capability tables in that
module mirror the handlers and a unit test pins them to the handler constants, so the panel can
never promise what the pipeline does not do. Two new options came with it: `keepIcc` (drop a
colour profile on purpose) and `keepArtwork` (keep tags but not the cover). Files the probe
cannot read (legacy containers only ffmpeg opens) still get the switches, with "unknown" before.

## D38 — Three-item centred header, a How-it-works page with a format map

The header is "Convert", "How it works" and "Capabilities", centred (2026-09-03; it was briefly
"Convert" and "About" the same day). The trust pill moved to the footer and the global "Strip all
metadata" switch into the file-list toolbar, where it sits next to the files it affects. The
How-it-works page was rebuilt with icons and key phrases; its centrepiece is
`FormatExplorer`: every format the registry reads or writes as a chip, and picking one lights up
every reachable target with the engine the planner would use (copy, native, wasm, ffmpeg) while
the rest dim. It is computed from `validTargets` and `planCandidates`, the same calls the
converter makes, so it cannot drift from the app. Chips never change size: the engine is a fixed
dot that only changes colour, because a text badge appearing inside a chip reflowed the whole
row on every click; colours and opacity ease over 300 ms.

## D39 — An eye on the metadata itself

Rows in the properties panel that stand for real data (camera and date, location, colour
profile, tags, album art, the tracks) carry an eye button that unfolds the data, read only:
recognisable EXIF fields, the GPS position in decimal degrees (with no map link: opening one
would send the coordinates to a third party), the ICC profile's name, the tag values, the cover
image itself. The probe collects these in the worker (`summary.ts` reads EXIF, GPS and ICC
headers; mediabunny gives tags and pictures), so the eye costs nothing at click time. A partial
GPS block (one coordinate) is shown as partial rather than hidden.

## D40 — The capabilities page describes this machine and measures it

Brandon wanted the page to say what the PC can do and how long things take (2026-09-03).
`src/core/device.ts` reads what the browser exposes (cores, approximate memory, platform, GPU
renderer, storage quota, downlink, isolation) and `src/core/estimates.ts` turns that into plain
statements whose numbers mirror the runtime (pool size, ffmpeg thread cap, the memory gates).
A "Measure" button runs `src/core/bench.ts` in a pool worker: 90 synthetic 640×360 frames
through the first WebCodecs encoder that accepts the config (hardware preferred) and a 1600×1200
WebP encode through the same jSquash path the converter uses, from which the page estimates a
10-second 1080p re-encode and a 12-megapixel photo. Nothing leaves the page; the measurement is
opt-in because it burns a few seconds of CPU.

## D41 — Cards animate the drawer, not themselves

The job card's `layout` animation scaled the whole card while the options drawer mounted, which
read as a rubber band. The card now animates position only and the drawer animates its own
height from zero with an ease-out curve; the eye details do the same.

## D42 — One page, two modals

The header is gone (2026-09-03). The app is a single page: the hero carries two links, "How it
works" and "Capabilities", that open modals built on a native `<dialog>` (focus stays inside,
Esc and the backdrop close it, the page behind stops scrolling). The modals are driven by the
route, so `/how-it-works` and `/capabilities` still deep-link, the back button closes them, the
PWA start page is unaffected and the existing tests kept their URLs. Closing navigates to `/`.
The old `/about` redirects.

## D43 — Tabs in Capabilities, the format map on the page

Brandon wanted the Capabilities modal not to scroll and the format map on the main page,
compact (2026-09-03). The modal now has two tabs (This device, Probes; a small WAI-ARIA tabs
component with arrow-key movement and a strip that sticks while a panel scrolls) and no
Copy-as-JSON button; How it works got three (Overview, Formats & defaults, Converters), the
converter registry having moved there at Brandon's request. The map moved to the bottom of the page, replacing the static
format list, with small chips and inline group labels; the How-it-works modal points to it.

## D44 — Motion where things used to pop

Brandon asked for motion wherever elements appeared, moved or resized instantly (2026-09-03).
Rules now applied: tab panels crossfade (`Tabs`), the format map's sentence fades on selection,
job cards crossfade the status pill and scale the cancel button in, slide the progress block
open and closed and fade in errors, the properties panel fades its rows in and slides toggle
reasons and eye details, and the capabilities bullets enter one by one. Loading states get
skeletons shaped like the content ("This device" tiles and bullets, the probe table) so the
numbers replace placeholders in place. All of it respects reduced-motion through `MotionConfig`.

## D45 — Probes as grouped chips

The 27-row probe table became six rows of chips (Platform, WebCodecs, Video encode, Audio
encode, Canvas encode, Image decode): a tick or a cross per feature, amber with a "main thread
only" or "worker only" note when the two probes disagree, the codec string as a tooltip, the
user agent as one muted line. Same data as before, a third of the height.

The Converters tab followed the same day: one compact card per handler with an engine dot and
its inputs and outputs as format names rather than MIME strings. A stack of ten still scrolled
the modal, so the cards sit in three columns by media type (Images, Audio, Video); only the
three main-thread handlers carry a tag, since a worker is the default. On a 768 px-tall
viewport the whole tab fits without scrolling.

## D46 — Conversions that are not a format swap

Five conversions arrived together (2026-09-03): animated GIF → video, audio → video with a
still picture, video → one frame or a contact sheet, audio → waveform or spectrogram picture,
and an image sequence → timelapse, slideshow or animated GIF. `docs/ROADMAP.md` keeps the
longer list they were chosen from.

Decisions they forced:

- **Variants are options, not targets.** "Video → PNG" could mean a poster frame or a contact
  sheet; "audio → PNG" a waveform or a spectrogram. Targets stay plain MIME types and the drawer
  carries a mode (`frameMode`, `audioImage`), so the target picker, the format map, the planner
  and the result naming needed no new concept.
- **An experimental switch, not a second app.** Handlers marked `experimental` are filtered by
  the planner unless `settings.experimental` is on (remembered in `localStorage`, the only
  setting that survives a reload). Flipping it re-plans idle jobs. Experimental _modes_ inside a
  normal handler (the contact sheet) are hidden by the drawer under the same switch.
- **Attachments and sequences extend the job, not the pipeline.** A job may carry one companion
  file (`attachment`, the background picture) and a sequence job carries `parts`; both travel to
  the worker inside `ConvertInput`. Sequence handlers declare `accepts: 'sequence'` and are the
  only ones offered to sequence jobs, so a single JPEG never sees "Images to video".
- **Hand-built outputs share one composer.** `video/shared/compose.ts` chooses the codec the
  way a transcode would, paints frames on an OffscreenCanvas and encodes through WebCodecs;
  animated, still and sequence outputs all use it and add an audio track when they have one.
- **Frame timing is explicit.** GIF delays are kept per frame (near-zero delays shown for 100 ms,
  as browsers do); the still-picture video paints two frames a second and places its last frame
  so that a full frame interval ends where the audio ends, because Matroska gives the final block
  the track's default duration whatever the encoder said.
- **Pure where it can be.** GIF walking, frame compositing, peaks, the FFT, the waveform and
  spectrogram rasterisers and the SVG writer are plain TypeScript with unit tests; only the
  decoders and encoders touch the browser.

## D47 — Target lists lead with the input's own category, and the probe may re-classify

With cross-category targets in the list (a GIF that can become MP4, audio that can become a
picture), "royalty-free first, then alphabetical" scattered them among the natural ones. Targets
now come in the input's category first, royalty-free before the rest, then the cross-category
ones in the same order.

The M4A fixture also exposed that an MP4 container with no video track is detected as MP4 video
(the bytes cannot say otherwise), which routed it to the video remux and, failing that, ffmpeg.
When the probe finds no video track in an MP4 or MOV it re-classifies the job as M4A: audio
targets, plus audio → video. WebM and MKV wait for an audio MIME of their own.

## D48 — Three bands on the page, a foldable map, and an "i" wherever a control needs a why

Brandon asked (2026-09-03) for the format map to stick to the bottom when the viewport is
taller than the content, the introduction to stay at the top, and the drop zone to sit in the
middle. The page is now three flex bands: the hero, a `flex-1 justify-center` band with the
drop zone and the files, and the map with `mt-auto`. Anything that animates its own height (a
drawer, the map folding) moves the middle band frame by frame through the flex layout; adding
or removing a card re-renders the page so the drop zone's `layout="position"` glides instead
of jumping.

The map folds behind a chevron and remembers it in `localStorage`. It stays mounted at zero
height when folded (`inert`, `aria-hidden`): unmounting it after the animation also removed
the gap above it, which read as a snap on the last frame.

Every control whose effect or limit is not obvious carries a small "i" at its top right
(`InfoTip`): hover or focus shows a bubble, tap toggles it, Escape and scrolling close it. The
bubble is portalled into the nearest `<dialog>` or the body with fixed positioning, so neither a
card's clipped height nor a modal's top layer can hide it, and the text is always reachable
through `aria-describedby`. The texts live in `src/components/help.ts` and are written for the
person using the page, not for whoever maintains it: no planner, worker or codec-API talk.

Two follow-ups the same day. The modal's open animation no longer scales the panel: on a
700 px panel a 98 % start is 14 px short, and the last of that growth lands after the fade is
essentially done, which read as the modal snapping to its full height. It now fades and slides
10 px. The Capabilities device tab keeps the machine's facts in one card and gives the measured
encode timings their own "Speed" section, with the Measure button beside them rather than in
the tab's header.

## D49 — Hover cards for the converters, a paste button, and a mobile pass

The Converters tab listed every input and output format on every card, which was too much to
read at once. Each card now shows a glyph, the name, the engine and "10 in · 7 out"; the format
lists sit in a card that appears underneath on hover or keyboard focus (`usePopover` and
`Popover`, shared with `InfoTip`) and stay in the accessibility tree through
`aria-describedby`. The "This device" tab carries a phone or desktop glyph from the probe.

The drop zone gained a clipboard button beside "paste from your clipboard": it reads media
through the asynchronous Clipboard API (a click is required for that), names the file
`pasted-<time>`, and explains itself when the clipboard holds no media or the browser refuses.
Keyboard paste keeps working through the page-wide listener.

A pass over every page and modal tab at phone width settled a few things: the paste icon stays
glued to its word, the format-map header keeps its info icon on the same row while its text
wraps, the "Formats & defaults" tab shortens to "Formats" so the strip stays one line tall, the
overview cards put the icon beside the title instead of above it, the device tiles use a smaller
value size so single words are not truncated, and the drop zone's top padding shrinks.

## D50 — Phone-specific copy and breaks, a Formats modal on phones, one colour per glyph

A few more phone decisions (2026-09-03). Short lines that wrap once are broken at their
punctuation with a `sm:hidden` line break (the drop zone's privacy line, the modal leads);
the hero subtitle is left to wrap naturally, since three short lines read worse than one wrap.
On phones the drop zone says "Tap to choose files" and drops "click to browse", because there is
no drag to speak of. The experimental switch sits on the buttons row without its word (the
"i" explains it) and the two buttons lose padding below the `sm` breakpoint so the row stays one
line from 360 px up.

The Formats section is a modal on phones: the same header at the bottom of the page navigates
to `/formats` instead of unfolding, because a wall of chips below the fold reads badly on a
small screen. The map itself is one component (`FormatMap`) rendered inline on wide screens
and inside the modal on phones; `useIsPhone` decides at render time, so resizing across the
breakpoint switches behaviour without a reload.

Glyphs carry one colour per meaning everywhere (`GLYPH_TONE` in `icons.tsx`, applied with the
`toned` prop): pictures sky, sound and experiments violet, moving pictures rose, trust and
privacy emerald, the machine amber. The properties table keeps colouring its glyphs by state
(present, kept, changed, removed), since there the colour is information, not decoration.

The footer credits the developer instead of repeating the privacy line, which the hero, the
drop zone and both modals already state.

## D51 — The page focuses once a file is on it

With files on the page the introduction is in the way, so the page has two states driven by
`jobs.length` (2026-09-03). Empty: the full hero (title, subtitle, tools on their own row), the
drop zone centred in the spare height and the Formats map at the bottom as the user left it.
Focused: the title on one row with the tools beside it as icons only (phones shorten it to
"Convert files…"), no subtitle, and the drop zone (a one-line drop row on wide screens, a
two-thirds "Choose files" plus one-third "Paste" pair on phones) with the file list right
under it, the pair centred in the height left under the title until it outgrows it and the
page scrolls. On wide screens the Formats section stays at the
bottom, folded: it can be opened, that is not remembered, and any change to the list folds it
again, so adding a file never leaves the map up. On phones it leaves the page for a small
"Formats" control in the footer that opens the modal; its "i" is one line, while the modal's own
"i" carries the full explanation. On phones the file toolbar (count, strip switch, Convert all,
Clear) fits one row: the count hides its "· N done", the buttons shrink, and the switch label
truncates before anything wraps.
Emptying the list brings everything back. The two hero and drop-zone states crossfade inside
an animated height (`AutoHeight` with `AnimatePresence mode="wait"`), so the layout change is a
settle rather than a jump.

Two modal fixes from phone use: the native dialog now has `overflow: hidden` (the UA default
is `auto`, which let the whole panel scroll off-screen when 100vh reached behind the browser
chrome) and a `100dvh` height, the panel caps at `88dvh`, and the page behind is pinned with a
fixed body as well as `overflow: hidden` on the root, since iOS Safari scrolls through the
latter. On phones the modal lead moves behind an "i" beside the title so the header stays one
line.

## D52 — Destructive presses ask twice, in place; tips open by pointer type

Remove (×) and Clear act on the second press (2026-09-03). The first turns the button red (the ×
keeps its glyph, Clear reads "Confirm") and a press anywhere else, Escape or leaving the button
disarms it (`ConfirmButton`). No dialog: a confirmation modal for a two-file list would weigh
more than the mistake it prevents, and the red state sits right where the finger already is.

The "i" tips open on mouse hover and on keyboard focus (`:focus-visible`) and toggle on tap or
click. They used to open on the emulated `mouseenter` a tap sends and then toggle straight back
off on the click that follows, so on phones they looked broken. The bubble is also clamped to
the viewport for both alignments; an end-aligned bubble from an anchor in the middle of a phone
screen used to run off the right edge.

## D53 — The page is a workbench: header, queue, and a panel that is help or inspector

The first design was rebuilt on 2026-09-03 from a Claude Design direction ("Workbench": rail,
queue, inspector), chosen over three alternatives because it scales from one file to many and
keeps everything about a file in one place.

- **One header** that never changes shape: the mark, a privacy pill that grows into "Nothing
  leaves your device" on hover or focus, the experimental switch and a "?" for the help. The
  batch actions live in the queue's own toolbar, not the header.
- **The queue is a table.** Each row has a tick, the file, an inline "Becomes" select (a target
  can change without opening anything), a Result column once anything has run (only at `xl`;
  below that the row's second line carries the result), a status pill, a download icon and a
  remove button. Clicking a row selects it; ticking rows scopes "Convert (n)" and "Combine (n)"
  to them, and with nothing ticked they take every ready or every image file. The header tick
  takes all or none.
- **The panel beside the queue is the help or the inspector**, never both. The help has three
  tabs driven by the routes (`/how-it-works`, `/formats`, `/capabilities`) and opens with the
  page on the first visit; closing it is remembered (`convert.help-dismissed`), and the "?"
  reopens the last tab. Selecting a file, or adding the first one, puts the inspector in its
  place: the file, its target, the options in one column, the properties table, progress, and
  the result with its download. With files but no selection the panel says so. Empty page,
  help closed: the queue takes the full width.
- **Below `lg` (1024 px) the panel becomes two bottom sheets** (`Sheet`, a native `<dialog>`
  with the same scroll lock as the old modals): the help from the "?", the inspector from a
  tap on a row. Nothing opens by itself on a phone; a sheet over the list would get in the
  way. Rows become cards with their own Download button and warnings, and a sticky "Download
  all" bar appears once two files are done.
- **Surfaces are flat** (`ground`, `panel`, `well`, `line`, `tint` in `index.css`), no glows:
  the panels need edges more than the page needs atmosphere. Notices are toasts, bottom right
  on wide screens and under the header on phones, and stay until dismissed.
- **The format map** shows the targets the experimental switch would add as dashed, dim chips
  with a "+n" count, groups the lit targets by engine underneath, and names the target a
  dropped file would land on. It is built from the planner, as before.

Object URLs for results are reference-counted with a deferred revoke, since the row and the
inspector show the same blob and React's development double-effect releases and re-acquires
in one tick.

## D54 — The queue shows the file, names the engine, and checks the limits before converting

Added on 2026-09-03 at Brandon's request: previews, the converter behind each target, warnings
about limits before a conversion rather than a failure after one, and the browser's memory use.

- **Every file gets a preview** (`src/core/preview.ts`, made in a pool worker right after the
  probe): the picture itself for images (decoded and shrunk by the browser where it can, by
  the app's own decoders for HEIC and TIFF up to 30 megapixels), one keyframe near the start
  for video (a tenth of the way in, at most three seconds, so a fade from black is skipped and
  only one packet is decoded), the cover art for a song or, without one, a waveform of the
  whole recording (up to twenty minutes). Previews are WebP blobs no wider than 640 px; rows
  show them as thumbnails (`Thumb`, with a badge on video and audio), the inspector at panel
  width (`SourcePreview`), where video and audio also get the browser's own player pointed at
  the file. SVGs and animated GIFs are shown as themselves. Nothing here is required: a file
  that cannot be previewed keeps its glyph and still converts.
- **The "Becomes" options name the engine** ("MP4 · stream copy", "WebP · built-in codec"),
  with the same dot inside the row's select, and the inspector adds a plan line ("stream copy ·
  Streams copied into MP4 as they are…"). The engine is not the planner's first candidate but
  what that candidate comes down to: `src/core/preflight.ts` mirrors the video and audio plans
  (which containers hold which codecs, which options force a re-encode, which rotations have to
  be baked) so a "stream copy" that would decline at runtime is called a re-encode up front,
  and one the browser cannot decode is handed to the fallback, or blocked when there is none.
- **Limits are checked before converting.** The same module mirrors every gate the handlers
  enforce (the fallback's 200 MB warning and 500 MB refusal, the 80-megapixel decode limit, the
  GIF caps, the animation cap, the sequence limit, a missing track, a codec the browser cannot
  decode) and adds what only the device knows (memory needed to decode a picture against
  `deviceMemory`, large files on phones). Blocks turn the status pill rose ("Too large", "No
  audio", "No decoder"), disable Convert for that row and drop it from "Convert all" (the
  toolbar counts it as "won't run"); warnings keep "Ready" in amber; notes stay in the
  inspector. A unit test pins the texts to the `LIMITS` constants. Estimates come from the
  opt-in speed measurement, which now lives in a device store so it survives tab switches.
- **A memory meter in the header** (`src/core/memory.ts`, `MemoryMeter`): Chromium reports the
  whole page through `performance.measureUserAgentSpecificMemory` once cross-origin isolated
  (workers and WebAssembly heaps included; asked for every ten seconds while converting, every
  thirty idle, because it rides on garbage collection) and the tab's heap through
  `performance.memory` (every second while converting); the number shown is the larger, the bar
  is against the heap limit. Browsers that report nothing show nothing rather than a guess. The
  This device tab shows the same reading under the memory tile.

## D55 — The site's own dropdowns, and a name for the result

Added on 2026-09-03 at Brandon's request: every dropdown is the page's own control rather than the
browser's, and the file a conversion produces can be named before it is downloaded.

- **One `Select` for every choice** (`src/components/Select.tsx`): a button in the shape of a
  field that opens a list portalled into the nearest `<dialog>` (or the body) with fixed
  positioning, the way the "i" tips already work, so neither a row's clipping nor a sheet's top
  layer can hide it. It follows the select-only combobox pattern: arrows open and move, Home and
  End jump, letters find (the same letter again cycles), Enter picks, Escape and Tab close and
  hand focus back to the field; a press, a scroll or a resize elsewhere closes it, as a native
  menu closes. Options carry what a native `<option>` cannot: a hint after the label ("MP4 ·
  stream copy"), a colour dot, a swatch, a glyph, a badge ("default", "experimental"), and headed
  groups. No native `<select>` is left on the site: the two target fields and the 23 option
  fields in the inspector all use the component.
- **The target list is organised**: grouped by what the target is (Images, Audio, Video), the
  source's own kind first, a lone group left unheaded; each option names the engine that would
  do it in that engine's colour, and the ones only the experimental switch offers are tagged in
  violet. The row's field shows the label and the dot; the inspector's adds the engine as a
  hint. Colour elsewhere only where it says something: the codec field's "keep the source codec"
  in the copy colour against the codecs in the re-encode colour, gradient swatches for the
  spectrogram colour maps, a "default" tag on bitrates, and hints on frame sizes, orders, fits
  and windows in place of the old parentheses.
- **Save as** (`NameField`, `src/core/naming.ts`): a field under the preview in the inspector
  holds the base name; the extension is not typed, it follows the target, or the result once
  there is one. Characters no file system accepts, control characters, trailing dots and spaces
  are dropped, the length is capped at 120, and an empty or unusable name means the source's own
  (the placeholder). The name is read when the download happens, not when the conversion ran, so
  renaming a finished file renames its download, and "Download all" zips under the chosen names
  too. `Job.outputName` holds it; `savedName(job)` is the one place a result's name is made.
- **Tests drive the dropdowns through `choose()` and `optionText()`** in `tests/e2e/ui.ts`: the
  field reports its value in `data-value`, its list is `<testId>-menu`, its rows are
  `[role="option"][data-value]`. Playwright's `selectOption` no longer applies anywhere.

## D56 — Tabs in the "Becomes" list, Combine for ticked rows only, the switch in the footer

Added on 2026-09-03 at Brandon's request, on top of D55.

- **The target list is tabs, not stacked sections.** One tab per kind (Video, Images, Audio),
  the upload's own kind first and open; left and right arrows move between tabs, letters and
  up and down stay within one. This is `Select`'s `layout="tabs"`; the option fields keep the
  plain list. The tests reach a target on another tab through `choose()`, which reads each
  tab's `data-values`.
- **Locked tabs say what the switch would add.** With the experimental switch off, a kind that
  only experimental conversions reach (a song's pictures: waveform and spectrogram) keeps its
  tab, dimmed and marked with the flask; opening it shows those targets disabled with the
  experimental tag and a line saying what unlocks them. `useTargetGroups` finds them the way
  the format map does (`validTargets` with the switch forced on, minus what is offered), so the
  two cannot disagree. A kind with ordinary and experimental targets both is not locked; only
  its experimental options are disabled.
- **Combine acts on ticked rows only.** It used to fold every image on the page when nothing
  was ticked; now nothing ticked means nothing to combine, and the button is disabled with its
  tooltip saying to tick two or more. The help text says the same.
- **The experimental switch moved from the header to the footer**, next to the licence, where
  it reads as a setting rather than a mode; the header keeps the mark, the privacy pill, the
  memory meter and the help. The switch keeps its test id, and the locked tabs' note points to
  the bottom of the page.
