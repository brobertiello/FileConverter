# Design brief: alternative UI directions for Convert

Written 2026-09-03 from the code at version 1.0.0-rc.1 (commit `7b856ca`). It is the input for a
design exploration in Claude Design: everything the designer needs to understand the page, what it
does, who it is for, what cannot change, and what is wide open. Reference captures of the current
design sit in `docs/design-brief/` (listed in §4.7).

**The ask.** Produce about four entirely new UI directions for the same product. They must differ
from one another in how the site is organised: the navigation model, where files, options,
formats and help live, and how a batch of files is presented. Not four colourways of the same
layout. Each direction should be a coherent, buildable design at desktop and phone widths covering
the states in §6.2. Brandon will pick one to switch to, borrow from several, or keep the current
design. Nothing here is precious except what §2 and §5 mark as fixed.

---

## 1. The product

### 1.1 What it is

**Convert** (convert.brobertiello.com, not yet public) is a single-page web app that converts
files between formats **entirely inside the browser**. Images, audio and video. No upload, no
server, no analytics, no third-party error reporting. The file bytes never leave the device, and
the page's Content Security Policy makes that verifiable: it can only talk to its own origin, so
the browser's Network tab shows nothing but the app's own assets.

It is a portfolio project by Brandon Robertiello, free software under the AGPL-3.0, inspired by
convert.to.it and VERT.sh. Polish and a credible privacy story matter as much as format breadth.
It installs as a PWA and works offline after the first visit.

Tagline in use: **"Convert files without uploading them."** Subtitle: "Images, audio and video,
converted by your own browser. Nothing leaves your device." Browser title: "Convert — in-browser
file converter". The mark is a rounded dark square with two sky-blue arrows, one pointing right
above one pointing left (the favicon; see the captures).

### 1.2 Who it is for and why they come

Ordinary people with one file in the wrong format, who would rather not hand it to a random site:

- **iPhone photos.** HEIC → JPEG for a form, a listing, a website. The number one request. The
  photo carries EXIF, GPS and a colour profile; the app rotates it upright, drops the location by
  default and says so.
- **Screenshots and web images.** PNG → WebP or JPEG, smaller; resize for a blog; PNG → ICO for a
  favicon; SVG → PNG at a chosen width.
- **Screen recordings and phone videos.** MOV → MP4 for sharing (a stream copy, done in seconds
  with no quality loss); WebM → MP4; MKV → MP4; a legacy AVI or WMV through the ffmpeg fallback.
- **Audio.** MP4 → MP3 (extract the sound), WAV → MP3 or FLAC, a voice memo M4A → MP3, OGG → MP3.
  Tags and album art travel with the file.
- **Social and web quirks.** GIF → MP4 for sites that want video; audio → a video with the cover
  art, for sites that only take video; a video's poster frame; a video → GIF.
- **Batch.** A folder of photos to JPEG, then one ZIP. "Apply these options to all files."
- **Experimental (behind a switch).** Video → contact sheet; audio → waveform or spectrogram
  picture (PNG, JPEG, WebP, SVG); a set of photos → timelapse, slideshow or animated GIF.

Two audiences read beyond the tool: **privacy-conscious people** who want to check the claim
(the How-it-works and Capabilities surfaces exist for them), and **portfolio readers** (engineers,
recruiters) who judge craft. Both should find the story in under a minute.

Contexts: a laptop with drag-and-drop and many files at once; a phone, one-handed, often through
paste or the share flow, on a small screen with tight memory; sometimes offline.

### 1.3 What it is not

Not a document converter (PDF/DOCX are out of scope for v1), not an editor (no cropping UI,
no timeline), not a cloud service (no accounts, no history, nothing persists except two
preferences). Raster → SVG tracing is not offered.

### 1.4 The promises the UI has to make believable

1. **Nothing leaves your device.** Visible at first glance, and backed by a way to check it.
2. **It knows what your file really is.** Types come from the bytes, not the name; a PNG named
   `.jpg` is called out.
3. **It tells you what it will do to the file before it does it**, property by property
   (transparency, EXIF, location, colour profile, tags, tracks): what is there, what will be kept,
   changed or removed, and a switch wherever there is a choice.
4. **It fails loudly and specifically.** No silent fallbacks, no "Conversion failed".
5. **It is honest about the machine.** Capabilities are probed live; the Capabilities surface says
   what this device can do and how long things take.

---

## 2. Hard constraints that shape any design

These come from the engineering and legal decisions and do not move.

1. **No external resources, ever.** Cross-origin isolation blocks anything not self-hosted. Fonts
   are the system stack today (`ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto…`);
   a design may specify a web font only if it is bundled with the app (a proper open licence),
   and must name a system fallback. No icon CDNs, no hosted images; illustrations ship as SVG in
   the bundle.
2. **Capabilities vary by browser and are only known at runtime.** Which targets and codecs a file
   can reach depends on the browser (Linux Chromium has no H.264 or AAC encoder; Safari lacks
   some storage APIs; some phones have no hardware encoder). The design must accommodate target
   lists that differ per device, options that appear or vanish, and a specific
   "…is not supported by this browser" failure.
3. **Patent-gated capabilities** (H.265 encode, AAC encode, HEIC encode) can be switched off in
   configuration; the UI must not hard-code their presence.
4. **Heavy things load lazily.** Codecs load on first use ("Loading converter…"); the ffmpeg
   fallback is a 32 MB download fetched once, with progress. First conversions can take seconds
   before any percentage appears. Silence must never read as a hang.
5. **Memory is the limit, not the network.** The ffmpeg path warns at 200 MB and refuses at
   500 MB before loading anything; images above 80 megapixels are refused; phones get a notice
   for files above 150 MB. Video → GIF is capped at 30 s and 720 px wide.
6. **Metadata policy (defaults).** Photos: orientation baked in; EXIF, GPS and the embedded
   thumbnail stripped by default, each restorable per file by a switch (GPS only if EXIF is
   kept); colour profile kept where the pixels still match it. Audio: tags and album art kept by
   default. Video: tags stripped by default, tracks preserved on a stream copy. One global "Strip
   all metadata" switch overrides everything. Every compromise the engine makes is listed as a
   warning on the result.
7. **Destructive actions confirm in place**, never through a dialog: the first press turns the
   control red ("Confirm"); pressing elsewhere or Escape disarms it.
8. **Phones are first-class.** 390 px wide is the design floor; one-handed use; tap semantics
   (hover does not exist; tips toggle on tap); modals that cannot scroll off-screen; rows that
   stay on one line without relying on pixel budgets (Linux fonts are wider than Windows fonts,
   which has already broken layouts once).
9. **Accessibility is real, not decorative.** Keyboard operation throughout (visible focus rings,
   a skip link, WAI-ARIA tabs, native `<dialog>` modals with focus trapping), switches that are
   real checkboxes, live-region announcements of batch progress, every "i" text reachable by
   assistive tech, reduced-motion respected. Colour is never the only carrier of state.
10. **The stack.** React 19, TypeScript, Tailwind 4, Motion (Framer Motion), React Router. Designs
    should be implementable with those and plain SVG: no canvas-drawn chrome, no WebGL
    backgrounds, no video textures.
11. **Copy rules** (Brandon's, confirmed several times). Terse. One-line bullets with an icon and a
    bold key phrase rather than paragraphs. Public-facing product language, never developer notes:
    no "planner", "worker", "WebCodecs" in UI text (engine names such as "ffmpeg" and
    "WebAssembly" are allowed in the format legend and the How-it-works surface). Anything not
    self-explanatory gets a small "i" whose text lives in one place; secondary detail goes behind
    hover cards or tips rather than sitting on the page.

---

## 3. Functional inventory: what the page does today

Every function below must exist somewhere in each new direction (it may be reshaped, merged,
renamed or moved; it may not be dropped). The order follows the user's journey.

### 3.1 Empty state (first visit)

- **Hero.** Mark + "Convert files **without uploading** them." + subtitle. Two links, "How it
  works" and "Capabilities" (they open modals), and the **Experimental** switch with an "i".
- **Drop zone.** A large dashed area: "Drop files here / or click to browse, or paste from your
  clipboard [paste button]" with, at the bottom, "Your files never leave this device. Nothing is
  uploaded, to us or to anyone else." Accepts drag-and-drop (highlights on drag-over), click (file
  picker, multi-select), Ctrl/⌘+V anywhere on the page, and a Paste button that reads the clipboard
  (with explanatory notices when the browser refuses or the clipboard holds no media). On phones
  it reads "Tap to choose files / or paste from your clipboard".
- **Formats.** A collapsible section at the bottom: "Formats. 30 formats; open to see what each
  can become." (§3.9). On phones this section opens a modal instead of unfolding.
- **Footer.** "Developed by Brandon Robertiello" (link to brobertiello.com) · "Free software ·
  AGPL-3.0 · v1.0.0-rc.1".

### 3.2 Adding files

- Files are **detected by their bytes** in a worker, then **probed** for what they contain
  (tracks, EXIF, GPS, ICC, tags, art, transparency, animation) without decoding them.
- Each file becomes a **card** (§3.3) in a list under the drop zone. Adding a file **focuses** the
  page: the hero shrinks to one row, the drop zone to one line, the Formats section folds (§4.1).
- **Notices** (amber banners above the list, dismissable): the `.MOV` half of an iPhone Live Photo
  is skipped ("Skipped IMG_1234.MOV: it is the video half of a Live Photo."); a file above 150 MB
  on a phone gets a memory warning; clipboard failures; "A sequence needs at least two images."
- **Unsupported** files stay in the list with a status pill and an explanation ("Detected
  application/x-foo, which is not supported yet." / "Could not recognize this file type.").
- **Mislabelled** files say so in the card's subtitle: "PNG (named like JPEG, but the bytes say
  PNG)". Types guessed from the name alone say "(guessed from the file name)".
- An MP4/MOV with no video track is re-classified as **M4A** audio once probed.

### 3.3 The file card

Anatomy today (top to bottom):

1. **Header row.** Type glyph (picture, sound, video, or a generic file), file name (truncated,
   full name on hover), "1.1 KB · JPEG" subtitle, **status pill**, **remove ×** (confirm twice).
2. **Action row.** "Convert to" + **target select** (§3.4), **Convert** (primary; becomes "Convert
   again" after a run), **Cancel** (only while running), **Options** / "Hide options", and, when
   the drawer is closed and something is set, a one-line **options summary** ("quality 82 ·
   fit 1920×1080 · keep EXIF").
3. **Options drawer** (§3.5), unfolding inside the card.
4. **Progress block** while running: phase label ("Loading converter… · Image codecs"), percent
   when known, a bar (sliding indeterminate bar when the length is unknown). Queued cards read
   "Waiting for a worker…".
5. **Result block** when done (§3.8), **error block** when failed, "Cancelled. Nothing was
   written." when cancelled.

Statuses: Detecting · Ready · Unsupported · Queued · Converting (pulsing dot) · Done · Failed ·
Cancelled. Phases: Loading converter… · Reading… · Converting… · Encoding… · Copying streams… ·
Finishing….

A **sequence card** (experimental: several images combined) is titled "12 images:
IMG_0001.jpg … IMG_0012.jpg" with the total size and "Image sequence (JPEG, PNG)".

### 3.4 The target picker

A select listing every format the file can become **on this browser**, in the file's own
category first (royalty-free formats before patented ones), then the cross-category ones (a GIF
that can become MP4; audio that can become a picture). Experimental pairs are suffixed
"· experimental" and get an "i". A file's **own format is a target too**: JPEG → JPEG to resize
or recompress, MP4 → MP4 to shrink or change the codec, MP3 → MP3 at another bitrate (formats the
app cannot write, HEIC/HEIF/TIFF/SVG/WMA and the legacy video containers, are the exception).

Pre-selected defaults: HEIC, HEIF and AVIF → JPEG; JPEG and PNG → WebP; WebP, TIFF, BMP, GIF, ICO
and SVG → PNG; MOV, MKV and WebM → MP4; MP4 → WebM; legacy video (AVI, WMV, FLV, MPEG, 3GP,
OGV) → MP4; MP3 → WAV; every other audio format → MP3; an image sequence → MP4. Changing the
target re-plans the file and refreshes the options and the properties panel.

### 3.5 The options drawer

Grouped fields under a section label with an "i" that explains the group; then the **Properties
and metadata** panel (§3.6); then a footer: "Options apply to WebP output." and **"Apply these
options to all files"** (only with several files). Every non-obvious field has its own "i".
Which groups appear depends on the input and the target:

| Conversion                                     | Fields                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Image → image                                  | Quality slider 0–100 (JPEG 85, WebP 82, AVIF 65 by default; lossy targets only) · Lossless checkbox (WebP, AVIF) · Effort: Fast (bigger file) / Balanced / Thorough (smaller file, slower) · Resize: Original size / Fit within (max width, max height) / Scale by percent · Background for transparent areas (colour; JPEG, BMP, GIF) · ICO sizes (16, 24, 32, 48, 64, 128, 256; default 16, 32, 48, 256) · Render width for SVG inputs |
| Video → video                                  | Video codec (per container: H.264 "plays everywhere", H.265/HEVC, AV1 "smallest, newer players", VP9, VP8) · **Re-encode video** switch ("Off: the video is copied untouched") · Quality slider · Bitrate override (kbps) · Frame rate cap (fps) · Resize · Trim start/end (seconds)                                                                                                                                                     |
| Video → GIF                                    | Frames per second · width (capped at 720) · Trim; the group text explains the 30 s / 720 px limits                                                                                                                                                                                                                                                                                                                                       |
| Video → image                                  | What to make: One frame / Contact sheet (experimental) · Frame time (clock + seconds) · Sheet: Layout (Grid / One row / One column), Frames, Columns, Thumbnail width, "Time under each frame", "Header with name, length and size", "Nearest keyframes only", Background                                                                                                                                                                |
| Audio → audio                                  | Bitrate presets (MP3 96–320, default 192; Opus 48–192, default 128; …) · Sample format for WAV/AIFF (keep / 16-bit / 24-bit / 32-bit float) · Sample rate (Keep / 48000 … 8000) · Channels (Keep / Stereo / Mono) · Trim                                                                                                                                                                                                                 |
| Audio → video (still picture)                  | What to show: the cover art in the file / a solid colour / a picture of your choice (attach a file) · Fit: inside the frame / fill / over a blurred copy · Frame size: source / 1920×1080 / 1280×720 / 1080×1080 / 1080×1920 · "Write the title and artist onto the picture" · Background colour · codec and quality                                                                                                                     |
| GIF → video                                    | Play: Once / Twice / 3 times / 5 times / Repeat until at least 10 / 15 / 30 s · Behind transparent areas (colour) · codec and quality                                                                                                                                                                                                                                                                                                    |
| Images → video or GIF (sequence, experimental) | Order: by file name (natural) / by capture time (EXIF) / as added · Mode: Timelapse (one frame per image, fps) / Slideshow (seconds per image, dissolve) · Fit · Frame size · Background                                                                                                                                                                                                                                                 |
| Audio → picture (experimental)                 | Kind: Waveform / Spectrogram · Size (width × height, presets Wide banner 1600×400, Full HD, Square, Small strip) · Waveform: Style (Filled / Mirrored / Bars / Outline), Channels (one shape / one lane per channel), Colour, Background, "Scale the loudest peak to the full height" · Spectrogram: Window (1024 / 2048 / 4096 samples), Colours (Magma / Viridis / Greyscale), "Logarithmic frequency axis"                            |

### 3.6 The properties and metadata panel

A table inside the drawer, header "Properties and metadata" with "JPEG → WebP" and an "i" ("Left:
what your file contains. Right: what the converted file will contain…"). Columns: **Property** ·
**In your file** · **In the result** · **Keep** (a switch where there is a choice; disabled with a
reason such as "Keep the camera and date info first").

Rows, as applicable: Transparency · Animation · Camera and date (EXIF) · Location (GPS) · Colour
profile (ICC) · Orientation · Embedded thumbnail · Picture (cover) · Video · Rotation · Audio ·
Subtitles and other tracks · Tags · Album art · Images (for a sequence). States: before =
Present / None / Unknown; after = Kept / Changed / Removed / None / Unknown, each with a short
reason ("stripped by default", "baked into the pixels; upright everywhere", "embedded while the
pixels still match it", "always removed"). Rows that stand for real data carry an **eye** that
unfolds it read-only: EXIF fields, the GPS position in decimal degrees (deliberately no map link),
the ICC profile's name and size, tag values, the cover image, the video codec/frame size/rotation/
duration. "Inspecting the file…" while the probe runs; "Nothing to decide for this pair" when
there are no rows.

### 3.7 The list toolbar and batch

One row above the cards: "**3 files** · 3 done" · **Strip all metadata** switch + "i" · then, when
relevant, **"Combine 4 images into a video"** (experimental, when two or more idle images are
listed) + "i", **"Download all (3) as ZIP"** ("Zipping…" while building; appears with two or more
results) · **Convert all** (primary; disabled when nothing is ready; runs several files at a time
through a worker pool of up to 4) · **Clear** (confirm twice: reads "Confirm" in red). On phones
the count, switch, Convert all and Clear share one row; Combine/Download all take a line of their
own. A polite live region announces "2 of 3 converting…" / "3 of 3 converted, 1 failed."

### 3.8 Progress, results and errors

- **Result block:** a preview (64 px image thumbnail; a `<video>` player; an `<audio>` player),
  then "**WebP** 684 B **(−42 %)** · 48×64" or "**MP4** 15.0 KB (−68 %) · 240×320 · 0:02" (size
  delta green when smaller, amber when larger; dimensions or duration), the engine that did it in
  small text ("Image codecs", "Container remux", "Audio encode", "ffmpeg.wasm (fallback)"), a list
  of **warnings** ("⚠ Streams copied without re-encoding (H.264)."; alpha flattened; profile
  dropped; tracks dropped; first frame only…), and a **Download** button (a real download in the
  tab; the file name keeps the original base name with the new extension).
- **Error block:** a rose box with a specific message ("No audio track was found in this file.",
  "The trim end must be after the trim start.", "MKV → MP4 is not supported by this browser.",
  "AAC encoding is switched off in this build.", a size refusal that names the file's
  size and the limit) and a "Technical detail" disclosure with the raw cause.
- Cancel stops the worker (or terminates ffmpeg) and leaves "Cancelled. Nothing was written."

### 3.9 The format map ("Formats")

Every format the app reads or writes as a chip, in three rows (Images 11 · Audio 9 · Video 10;
30 in total). "Pick a format to see what it can become." Picking one lights up every reachable
target and dims the rest: "**MOV** can become **17 formats**" (the count includes MOV itself,
since a file can be re-encoded into its own format).
Each lit chip's dot takes the colour of the **engine** that would do the work: **copy** (stream
copy, emerald) · **native** (browser codecs, sky) · **wasm** (WebAssembly codec, violet) ·
**ffmpeg** (fallback, amber); a dashed violet border marks experimental pairs. A legend explains
the dots ("dot = first choice; the next engine is tried if it declines"). Chips never change size
when they light up (Brandon rejected reflow). The map is computed from the same planner the
converter uses, so it can never disagree with the target picker. Full reachability in Appendix B.

Today: desktop keeps it at the page bottom, foldable (its fold is remembered while the page is
empty; with files on the page it folds on every list change); phones open it as a modal from the
section header or, once files are on the page, from a "Formats" control in the footer.

### 3.10 "How it works" (a modal today, three tabs)

Lead: "Files convert inside your browser. No upload, no server."

- **Overview.** Three pillars: **Nothing leaves your device** ("The page can only talk to its own
  origin. Watch the Network tab."), **Works offline** ("Shell and used codecs stay cached; installs
  as an app."), **Free software** ("AGPL-3.0, on mediabunny, jSquash, libheif, LAME and
  ffmpeg.wasm."). Then "What happens to a file" in four steps: **Identified by its bytes** ("A PNG
  named .jpg is still a PNG."), **Planned** ("Stream copy → browser codecs → WebAssembly → ffmpeg
  last."), **Converted in a worker** ("The page stays responsive; codecs load once and stay
  cached."), **Handed back** ("A download in this tab. Nothing stored, nothing sent.").
- **Formats & defaults.** Bullets: the format map; which inputs use the ffmpeg fallback ("AVI, WMV,
  FLV, MPEG, 3GP, OGV, WMA … 32 MB, fetched once"); GIF → video, audio → still picture, video → one
  frame, animated WebP keeps its first frame; the experimental set. Metadata defaults: EXIF
  stripped by default, GPS never travels unless switched on, colour profiles kept where the pixels
  still match, audio tags and art kept. Limits: memory; the ffmpeg 200/500 MB thresholds.
- **Converters.** The 15 conversion engines as compact cards in three columns (Images: Image
  codecs, Browser canvas, Browser SVG renderer, Images to video · Audio: Audio stream copy, Audio
  encode, Audio to video, Audio to picture, ffmpeg.wasm · Video: Container remux, WebCodecs
  transcode, Video to GIF, Video to image, GIF to video, ffmpeg.wasm), each with a glyph, its
  engine, "10 in · 7 out", tags for "main thread" and "experimental", and a hover card listing the
  formats it reads and writes.

### 3.11 "Capabilities" (a modal today, two tabs)

Lead: "Probed live, in this tab and in a worker. Nothing leaves the page."

- **This device** (with a phone or desktop glyph). "Only what changes a conversion." Six tiles:
  Cores · Memory · GPU · WebAssembly (Multithreaded / Single-threaded) · Scratch space · Network.
  A list of plain-language readings with a coloured dot (good / note / warn): "Up to 4 files at
  once", "Multithreaded WebAssembly", "About 8 GB of memory", "12 GB of scratch space", "ffmpeg
  core: about 3 s to fetch". A **Speed** section with an opt-in **Measure speed** button ("Runs a
  short test conversion on this device…") that adds "10 s of 1080p re-encodes in about 4 s" and
  "12 MP photo to WebP in about 2 s", or "No native video encoder". Skeletons while loading.
- **Probes.** Six rows of chips, tick or cross each: Platform (Cross-origin isolated,
  OffscreenCanvas, Private file system, Save-file picker, CPU cores, ffmpeg core) · WebCodecs
  (VideoEncoder, AudioEncoder, ImageDecoder) · Video encode (H.264, H.265, VP8, VP9, AV1) · Audio
  encode (AAC, Opus…) · Canvas encode (PNG, JPEG, WebP) · Image decode (AVIF, HEIC…). Amber with
  "main thread only" / "worker only" when the two probes disagree; the raw codec string in a
  tooltip; the user-agent string in one muted line.

### 3.12 Footer, settings, offline and notices

- **Settings that exist:** Experimental (remembered on the device; flipping it re-plans idle
  files and changes which targets and options are offered), Strip all metadata (per session),
  the Formats fold (remembered only while the page is empty). There is no settings page.
- **Offline / PWA.** After the first visit the shell and every codec used so far stay cached; the
  app installs to a phone or desktop (standalone, theme colour #020617). When a new version has
  been cached, a notice appears: "A new version of Convert is ready. Reload the page to use it."
- **Routes.** `/`, `/how-it-works`, `/capabilities`, `/formats` (deep-linkable; the back button
  closes a modal). A redesign may turn these into pages, panels or anything else, but the three
  surfaces should stay linkable.

---

## 4. The current design (the baseline to depart from)

### 4.1 Layout and the two page states

- One column, max width 48 rem (768 px), centred, generous vertical padding (40 px, 56 px on
  desktop), footer full-width below. Three bands: hero at the top, a flexible middle band that
  centres the drop zone in the spare height, the Formats section pinned to the bottom.
- **Empty:** full hero, big drop zone, Formats open at the bottom (capture 01).
- **Focused** (one or more files): title on one row with the tools beside it as icons only
  (phones: "Convert files…"), no subtitle, a one-line drop row (phones: a "Choose files" +
  "Paste" button pair), the toolbar and the cards right under it, the pair centred in the height
  left under the title until the list outgrows it, Formats folded (phones: moved to the footer).
  Emptying the list relaxes everything back (captures 03–06, 13–14).
- Modals: a centred panel, 48 rem wide, capped at 88 % of the viewport height, blurred dark
  backdrop; header with title, a lead line (on phones the lead hides behind an "i" beside the
  title), a close ×; a segmented tab strip that sticks while the body scrolls. Rule: a modal tab
  should **fit a 768 px-tall viewport without scrolling**; density comes from tabs, columns and
  chips, not long stacks (captures 08–11, 15–17).

### 4.2 Visual language (tokens)

| Token                                | Value                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page background                      | `#020617` (slate-950) with two soft radial glows: sky-blue at the top centre, indigo at the top right                                                                                                                                                                                                                     |
| Surfaces                             | cards `slate-900/60` with `slate-800/80` borders and a 1 px inner highlight; modal surface `#0b1120`; fields `slate-950/80`                                                                                                                                                                                               |
| Radii                                | cards and modals 16 px; buttons and fields 8 px; icon buttons and pills fully round                                                                                                                                                                                                                                       |
| Text                                 | slate-100 body, slate-300 secondary, slate-400 muted, slate-500 hints, white for key phrases; section labels 11 px uppercase, letter-spacing 0.12 em, slate-500                                                                                                                                                           |
| Type                                 | system sans; h1 30 px (36 px desktop) semibold, tight tracking, the key phrase extra-bold white; body 14 px; small 12 px; monospace only for the user-agent string                                                                                                                                                        |
| Accent                               | sky-400 `#38bdf8`: primary buttons (dark text on sky), selected source chip, focus rings (sky-300), links (sky-300)                                                                                                                                                                                                       |
| Status colours                       | sky = queued/running/native engine · emerald = done/kept/stream copy/trust · amber = warnings/unsupported/changed/ffmpeg · rose = failed/removed/destructive · violet = WebAssembly/experimental                                                                                                                          |
| Glyph tones (one colour per meaning) | pictures sky · sound and experiments violet · moving pictures rose · trust and privacy emerald · the machine (CPU, memory, GPU, storage, network) amber. The properties table instead colours glyphs by state (present, kept, changed, removed).                                                                          |
| Icons                                | 24-unit stroke icons, 1.8 px stroke, drawn in-house (about 30 glyphs: image, audio, video, camera, location, palette, tag, artwork, alpha, animation, route, cpu, shield, offline, code, fingerprint, download, eye, memory, gpu, storage, network, bolt, flask, frames, waveform, thumbnail, desktop, phone, clipboard…) |

### 4.3 Components in use

Primary / outline / ghost / icon buttons (32 px round icon buttons) · status **pills** (22 px
tall) · **switches** (36×20, sky when on; real checkboxes underneath) · selects and inputs with a
sky focus ring · range sliders · colour inputs · the **card** · the **InfoTip** (a 16 px "i"
circle that opens a 272 px bubble on hover/focus, toggles on tap, clamps to the viewport) ·
**Popover** hover cards · **Tabs** (segmented control, WAI-ARIA) · **Modal** (native dialog) ·
**skeletons** shaped like the content · the **ConfirmButton** (armed = rose fill) · amber
**notice** banners · the format **chip** (fixed size, coloured dot).

### 4.4 Motion rules

Motion everywhere something appears, moves or resizes; never a pop:

- Height folds (drawer, Formats, progress block, eye details) animate from zero with an ease-out
  curve (280 ms, `cubic-bezier(0.22, 1, 0.36, 1)`); fades 150–200 ms; list items slide into
  position (300 ms); status pills crossfade; the cancel button scales in; progress bars ease.
- Elements that fold stay mounted at zero height rather than unmounting (unmounting after the
  animation removed the gap and read as a snap on the last frame).
- Never scale a tall panel in an open animation (a 98 % start on a 700 px modal reads as it
  snapping to full height): fade and a 10 px slide only.
- Loading states show skeletons so numbers replace placeholders in place.
- Reduced motion is honoured globally.

### 4.5 Copy in use

Hero: "Convert files **without uploading** them." / "Images, audio and video, converted by your
own browser. Nothing leaves your device." Drop zone: see §3.1. Toolbar, statuses, phases,
results, errors: §3.3–3.8. The "i" texts and the modal texts are in Appendix A; they are the
current wording and may be tightened, not made wordier.

### 4.6 Brandon's taste, as stated during the build

- Likes icon-driven, informative UI that shows **state before and after** rather than bare
  settings; the properties table is the model.
- Dislikes wordiness ("too wordy" was the verdict on two earlier drafts); wants one-line bullets
  with icons and bold key phrases.
- Dislikes anything that **reflows** on interaction (chips changing size) or **snaps** or
  rubber-bands (cards scaling while a drawer opens).
- Wants modals that do not scroll, phone rows that stay one line, tips instead of always-visible
  detail, motion wherever things change, skeletons on loading.
- Chose a standalone **dark** look (no light theme) and explicitly wanted the desktop Formats
  section at the page bottom rather than in the footer. These are decisions about the current
  design, not laws for a new one, but a direction that reverses them should say why.

### 4.7 Reference captures (`docs/design-brief/`)

Desktop is 1280×860 at 1×; phone is an iPhone 13 emulation, 390×844 at 3× (1170 px wide files).

| File                              | Shows                                                                                                      |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 01-desktop-empty.png              | Empty page: hero, tools, drop zone, Formats map open, footer                                               |
| 02-desktop-format-map-heic.png    | The map with HEIC picked: seven targets lit, engine dots, legend                                           |
| 03-desktop-files.png              | Focused page with three files (JPEG, MP3, MOV): compact hero and drop row, toolbar, cards                  |
| 04-desktop-options-drawer.png     | The first card's drawer: Image group, properties table with switches, GPS details unfolded, "Apply to all" |
| 05-desktop-converting.png         | Right after "Convert all": queued/converting pills and progress                                            |
| 06-desktop-results.png            | All done: thumbnail, audio player, video player, size deltas, engine, a warning, "Download all (3) as ZIP" |
| 07-desktop-clear-armed.png        | The toolbar with Clear armed ("Confirm" in red)                                                            |
| 08-desktop-modal-how-it-works.png | How it works, Overview tab                                                                                 |
| 09-desktop-modal-converters.png   | How it works, Converters tab (three columns of engine cards)                                               |
| 10-desktop-modal-capabilities.png | Capabilities, This device tab (tiles, readings, Measure speed)                                             |
| 11-desktop-modal-probes.png       | Capabilities, Probes tab (chips)                                                                           |
| 12-phone-empty.png                | Empty page on a phone                                                                                      |
| 13-phone-files.png                | Files on a phone: one-row toolbar, cards, footer "Formats" control                                         |
| 14-phone-options-drawer.png       | The drawer on a phone (stacked before/after rows)                                                          |
| 15-phone-modal-formats.png        | The Formats modal with MOV picked                                                                          |
| 16-phone-modal-capabilities.png   | Capabilities on a phone                                                                                    |
| 17-phone-modal-how-it-works.png   | How it works on a phone                                                                                    |

---

## 5. Fixed versus open for the redesign

**Fixed**

- Everything in §2, and every function in §3 (reshape freely; drop nothing).
- The privacy promise is the first thing a visitor understands, and there is a path from it to
  the proof (How it works / Capabilities, whatever they become).
- The detected type and any name mismatch are shown; the properties-before-and-after idea
  survives in some form; warnings on results stay visible, not tucked away.
- The name "Convert", the developer credit and the AGPL line (the mark may be restyled).
- A dark appearance is required. A direction may add a light appearance or propose light as its
  primary with a dark counterpart shown; dark-only is fine.
- Terse, public-facing copy. New copy is welcome; walls of text are not.

**Open**

- The navigation model: modals, pages, side panels, sheets, a rail, a tab bar, a long scroll.
- Where Formats, How it works and Capabilities live, and whether they merge or split.
- The shape of a file: card, row, tile, timeline entry; list, table, grid, gallery, kanban by
  status.
- Where options live: inline drawer, right-hand inspector, bottom sheet, a modal, a wizard step.
- The batch model: per-file targets with "apply to all" (today), a global target with per-file
  overrides, a target chosen before files are added, groups by type.
- Typography (a bundled font is allowed), colour, density, spacing, shape language, illustration,
  the brand mark's treatment, tone of motion.
- Whether the page "focuses" the way it does now, and what the empty state sells.

---

## 6. What to produce

### 6.1 Four directions that organise the site differently

Pick four from the seeds below (or invent your own) such that no two share a primary
organisation. Name each direction.

1. **Workbench.** A two- or three-pane app: a slim left rail (Convert, Formats, How it works,
   Capabilities), the queue in the centre, a right-hand **inspector** for the selected file
   (target, options, properties, result). Batch actions in a header bar. Phone: the queue as a
   list with a bottom sheet inspector and a bottom tab bar. Optimises for many files and
   repeated use; the risk is feeling heavy for one photo.
2. **Guided flow.** A stepper: Add files → Choose what they become → Options → Convert → Download.
   One step at a time, large targets, a progress rail, "advanced" collapsed by default. Phone
   first by construction. Must still allow per-file targets and a way to skip straight to
   Convert with the defaults.
3. **Format-first.** The format map is the hero: choose "from" and "to" (or just "to") on a big
   map with the engine colours, then drop the files that apply; the batch inherits the pair.
   The map doubles as the capability explorer. Dropping files first must still work (the map
   then narrows to what those files can become).
4. **Batch console.** A dense table: name, detected type, size, target (inline select), options
   summary, status, result size and delta, actions; bulk-edit bar for selected rows; a side
   drawer for one file's properties. Keyboard-friendly, spreadsheet feel. Phone: rows collapse
   to compact cards. Risk: intimidating for casual visitors; the empty state must stay inviting.
5. **Gallery.** Visual tiles with real previews (image thumbnails, a video's frame, a waveform
   for audio), status and target as overlay chips, a popover or sheet for options, results shown
   in place with a before/after treatment. Feels like a photo app. Risk: legacy and audio
   formats have no natural picture; the properties table needs a home.
6. **Editorial page.** A long-scroll page for portfolio readers: the tool at the top (sticky or
   returning on scroll), then the privacy story, how a file travels, this device's readings and
   the format map, all inline rather than in modals; strong typography, possibly a light
   primary appearance. Risk: repeat users want the tool, not the essay; keep the tool one
   scroll away at most.

Other angles worth a look if they yield a fourth that is genuinely different: a command-bar /
terminal-like flow (type or drop, one line per file), a "share sheet" style phone-first
layout that treats desktop as a wide phone, or a kanban by status (Ready / Converting / Done).

### 6.2 Required artboards per direction

Desktop at 1440 × 900 (content may extend) and phone at 390 × 844, dark appearance (plus light
if the direction proposes it):

1. **Empty / first visit.**
2. **Files added:** four mixed files (a HEIC photo with GPS, a MOV screen recording, a WAV, an
   animated GIF), one of them with its options and properties open, and one notice showing
   (the Live Photo sidecar).
3. **In progress and done:** one file converting with a phase label and percent, the rest done
   with previews, size deltas, an engine label and one warning; "Download all as ZIP" available.
4. **The Formats surface** with a format picked (targets lit, engine legend).
5. **How it works** and **Capabilities** in whatever form the direction gives them (desktop
   required; phone if it differs materially).
6. **Details strip:** a failed file with its message and "Technical detail"; an unsupported
   file; the armed (red) Clear or remove state; the experimental switch on with "Combine 4
   images into a video"; a sequence card.

Use the real copy from Appendices A and D, or better copy in the same register. Use the real
format names and the real properties rows.

### 6.3 Rationale per direction (one page)

- The concept in three sentences and what it optimises for.
- An IA map: where each of the twelve functions in §3 lives (drop, detection and notices, the
  file, target, options, properties, batch toolbar, results, Formats, How it works, Capabilities,
  settings/footer).
- The phone strategy and how the one-file and the thirty-file cases both hold up.
- Trade-offs and what it gives up versus the current design.
- Motion and empty-state notes; the theming choice.

### 6.4 How the directions will be judged

- **Trust in three seconds:** "nothing leaves your device" is understood before any interaction.
- **Time to first conversion:** a default conversion in three interactions or fewer from landing.
- **Scales from one file to thirty** without either case looking wrong.
- **One-handed on a phone**; nothing depends on hover; rows and controls stay legible at 390 px.
- **Options are discoverable but out of the way**; the before/after honesty is kept.
- **Density without walls:** no long stacks, no scrolling modals, secondary detail behind tips or
  hover cards, terse copy.
- **Buildable** with React, Tailwind, Motion and inline SVG, with no external resources.
- **Accessible by construction:** visible focus, keyboard paths, state never carried by colour
  alone, contrast that passes at the chosen theme.
- **Distinct** from the current design and from the other three directions.

---

## Appendix A — Copy inventory

### The "i" texts (current wording; one place in the code)

- **Experimental switch:** "Turns on the conversions we are still refining: contact sheets,
  waveform and spectrogram pictures, and turning a set of photos into a video. They work, but
  their options may still change. Your choice is remembered on this device."
- **Strip all metadata:** "Removes camera details, location, tags and album art from every file
  you convert, whatever each file's own switches say. Photos still come out the right way up."
- **Properties table:** "Left: what your file contains. Right: what the converted file will
  contain with the chosen format and switches. Flip a switch to keep or drop an item for this
  file; the eye shows you the details."
- **Formats (brief, phone footer):** "Every format this page reads or writes, and what each can
  become."
- **Formats (full):** "Pick a format to see every format it can become here. The coloured dot
  shows how the conversion is done: copied without re-encoding, by your browser's own codecs, by
  a codec built into this page, or by the ffmpeg fallback."
- **Measure speed:** "Runs a short test conversion on this device, a few seconds of video and one
  large picture, to estimate how long real conversions will take. Nothing is uploaded."
- **Experimental target:** "This conversion is still being refined. It works end to end, but its
  options and its output may change."
- **Convert all:** "Converts every file that is ready, several at a time."
- **Combine images:** "Turns the images on the page into one job that becomes a timelapse, a
  slideshow or an animated GIF. The single images leave the list; add them again to convert them
  one by one."
- **Download all:** "One ZIP with every finished file, built right here in your browser."

Option groups: **Video** "Leave everything as it is and the video and audio are copied into the
new container untouched: fast, with no loss of quality. Change anything here and the video is
re-encoded." · **Drawn video** "This video is created from scratch, so there is no original
stream to copy. The codec and quality always apply." · **Animation** "Every frame keeps the timing
the GIF gives it. Repeating helps with sites that want a few seconds of video…" · **Still
picture** "A single picture shown for the whole length of the audio. Cover art comes from the
file itself; a picture you choose stays on this device." · **Frame** "Saves one frame from the
chosen moment as a picture. A contact sheet lays out several evenly spaced frames instead." ·
**Sequence** "Your images are put in order, fitted to one frame size and played back to back. A
timelapse shows each for a single frame; a slideshow holds each for a few seconds." · **Audio
picture** "Draws the sound as a picture, entirely on this device. Long recordings work just as
well as short ones." · **Image** "Quality and effort control the encoder. Resizing keeps the
proportions and never enlarges." · **Audio** "Bitrate applies to compressed formats only. Sample
rate and channels stay as they are unless you change them." · **GIF** "GIF files grow very
quickly, so they are limited to 30 seconds and 720 pixels wide. Fewer frames per second means a
smaller file."

Fields (short forms): codec ("H.264 plays everywhere; AV1 makes the smallest files but needs
newer players") · re-encode · quality ("70 is a good balance; 100 is close to lossless and very
large") · bitrate · frame rate · trim ("…the cut lands on the nearest earlier keyframe") · resize
· background ("The colour that fills transparent areas, because this format cannot store
transparency.") · effort · lossless · repeat · still source · fit · frame preset · title overlay
· frame time · frame mode · keyframes only · sequence order ("IMG_2 comes before IMG_10") ·
sequence mode · picture kind · image size · channels · normalize · window · colour map · log
frequency · audio bitrate ("192 kbps is hard to tell from the original for most music") · sample
rate ("MP3 supports only a fixed set of rates") · PCM ("16-bit is CD quality; 24-bit and float
keep more headroom for editing") · ICO sizes ("Windows uses 16, 32 and 48; 256 covers
high-resolution displays") · raster width.

### Buttons and labels

Convert · Convert again · Convert all · Cancel · Options / Hide options · Apply these options to
all files · Download · Download all (3) as ZIP · Zipping… · Clear / Confirm · Remove (×) / Press
again to remove · Choose files · Paste · Paste from your clipboard · Measure speed / Measuring… /
Measure again · Formats · How it works · Capabilities · Experimental · Strip all metadata ·
Keep (switch column) · Technical detail · Dismiss · Skip to content.

### Modal leads

How it works: "Files convert inside your browser. No upload, no server." · Capabilities: "Probed
live, in this tab and in a worker. Nothing leaves the page." · Formats: the full "i" text above.

---

## Appendix B — Format reachability (with the experimental switch on)

Engine letters: **C** stream copy · **N** browser codecs · **W** WebAssembly codec · **F** ffmpeg
fallback · **\*** experimental. For audio the first choice is a copy whenever the codec already
matches (MP4 → M4A, WAV → AIFF); otherwise the file is decoded and re-encoded (MP3 through LAME,
FLAC through an in-house encoder, AAC and Opus through the browser, PCM for WAV and AIFF). The map
shows the first choice; the next engine is tried if it declines.

| Input                                | Can become                                                                                                                                                                                                                                                        |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JPEG, PNG, WebP, AVIF, BMP, ICO      | JPEG · PNG · WebP · AVIF · GIF · BMP · ICO (all W), its own format included for a resize or recompress                                                                                                                                                            |
| HEIC, HEIF, TIFF                     | JPEG · PNG · WebP · AVIF · GIF · BMP · ICO (W); no encoder for the source format itself                                                                                                                                                                           |
| GIF                                  | JPEG · PNG · WebP · AVIF · GIF · BMP · ICO (W); MP4 · MOV · WebM · MKV (N, animated GIF → video)                                                                                                                                                                  |
| SVG                                  | JPEG · PNG · WebP (N, rendered on the main thread at a chosen width)                                                                                                                                                                                              |
| MP3, WAV, FLAC, M4A, AAC, Opus, AIFF | MP3 · WAV · FLAC · M4A · AAC · Opus · AIFF (C or N; its own format included, for another bitrate or depth); OGG (F); MP4 · MOV · WebM · MKV (N, still picture); JPEG · PNG · WebP · SVG (N\*, waveform or spectrogram)                                            |
| OGG                                  | the seven above (C or N); MP4 · MOV · WebM · MKV (N); JPEG · PNG · WebP · SVG (N\*); not OGG itself (no Vorbis encoder)                                                                                                                                           |
| WMA                                  | MP3 · WAV · FLAC · M4A · AAC · OGG · Opus · AIFF (F)                                                                                                                                                                                                              |
| MP4, MOV, WebM, MKV                  | MP4 · MOV · WebM · MKV (C when the streams fit, else N; its own container included, to shrink or change codec); AVI (F); GIF (N); JPEG · PNG · WebP (N, one frame; contact sheet N\*); MP3 · WAV · FLAC · M4A · AAC · Opus · AIFF (C/N, audio extracted); OGG (F) |
| AVI                                  | MP4 · MOV · WebM · MKV · GIF and every audio format (F)                                                                                                                                                                                                           |
| WMV, FLV, MPEG, 3GP, OGV             | MP4 · MOV · WebM · MKV · AVI · GIF and every audio format (F)                                                                                                                                                                                                     |
| Image sequence (2+ images combined)  | MP4 · MOV · WebM · MKV · GIF (N\*)                                                                                                                                                                                                                                |

Output-only formats (never read): none today; ICO, AVI and OGG are read too. Totals: 11 image,
9 audio and 10 video formats on the map.

---

## Appendix C — How much has to fit

- **Files:** typically 1–10, sometimes 30+; a sequence card can stand for up to 2 000 images.
- **Target lists:** 6 to 17 entries per file.
- **Options drawer:** 2 to 12 fields plus a properties table of 3 to 8 rows, each row with a
  before cell, an after cell with a reason, and sometimes a switch and an eye; unfolded details
  add 3 to 12 label/value pairs or a 96 px cover image.
- **Format map:** 30 chips in three rows plus a four-item legend.
- **How it works:** 3 pillars + 4 steps; 4 + 4 + 2 bullets; 15 engine cards.
- **Capabilities:** 6 tiles, 4–6 readings, 2 speed readings, ~27 probe chips in 6 groups, one
  user-agent line.
- **Toolbar:** up to six controls on one row.
- **Result:** preview + one line of numbers + engine + 0–3 warnings + Download.

---

## Appendix D — Sample data for mockups

Files (name · size · detected type → default target):

- `IMG_4821.HEIC` · 3.2 MB · HEIC → JPEG. Properties: Transparency None; Camera and date Present
  → Removed (stripped by default); Location Present → Removed (stripped with the EXIF); Colour
  profile Present (Display P3) → Kept; Orientation Present (rotated by the EXIF tag (6)) →
  Changed (baked into the pixels; upright everywhere); Embedded thumbnail Present → Removed.
- `Screen Recording 2026-09-01.mov` · 184 MB · MOV → MP4. Video H.264 1920×1080 · Audio AAC ·
  Rotation 0° · Duration 94.2 s. Result: MP4 183 MB (−1 %) · 1920×1080 · 1:34 · Container remux ·
  "⚠ Streams copied without re-encoding (H.264)."
- `podcast-take-3.wav` · 412 MB · WAV → MP3. Tags Present (title, artist) → Kept; Album art
  None. Result: MP3 56 MB (−86 %) · 39:02 · Audio encode.
- `reaction.gif` · 2.4 MB · GIF → MP4 (animated GIF → video). Animation Present (48 frames) →
  Changed; Transparency Present → Removed (flattened onto the chosen colour).
- `logo.png` named `logo.jpg` · 48 KB · "PNG (named like JPEG, but the bytes say PNG)" → WebP.
- `old-holiday.avi` · 640 MB · AVI → refused: the ffmpeg fallback needs the whole file in memory
  and stops at 500 MB (the real message names the size and the limit).
- `contract.pdf` · 1.2 MB · Unsupported: "Detected application/pdf, which is not supported yet."
- `notes.txt` · 4 KB · Unsupported: "Could not recognize this file type."

Device readings (a typical laptop): 8 cores · 16 GB · "Apple M2" or "NVIDIA GeForce RTX 3060" ·
Multithreaded · 42 GB scratch space · 85 Mbps. Readings: "Up to 4 files at once" · "Multithreaded
WebAssembly" · "About 16 GB of memory" · "42 GB of scratch space" · "ffmpeg core: about 3 s to
fetch". After measuring: "10 s of 1080p re-encodes in about 4 s" · "12 MP photo to WebP in about
2 s". A phone: 6 cores · "Phone or tablet memory" (warn) · Single-threaded WebAssembly (warn) ·
"No native video encoder" (warn).

Error messages in use: "No audio track was found in this file." · "The trim end must be after the
trim start." · "AAC encoding is switched off in this build." · "Conversion cancelled." · "MKV →
MP4 is not supported by this browser." · "No converter for WMA → Opus is available in this
browser." · "This is not a WAV file." · "Compressed AIFF-C files are not supported."

Notices in use: "Skipped IMG_4821.MOV: it is the video half of a Live Photo." · "Nothing to paste:
copy an image, audio or video first, then try again." · "This browser cannot read the clipboard
from a button. Press Ctrl+V (or ⌘V) on the page instead." · "A new version of Convert is ready.
Reload the page to use it." · "clip.mp4 is 210 MB. Phone browsers have little memory to spare, so
a conversion this large may fail; a laptop is the safer bet."
