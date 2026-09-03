# Roadmap and ideas

Everything that came up while thinking about conversions beyond the direct ones, with where each
idea stands. "Done" items are in the code; the rest are kept here so they stay in mind. Dates are
when the entry was last touched.

## Done (2026-09-03)

| Conversion                     | Tier         | Handler          | Notes                                                                                                   |
| ------------------------------ | ------------ | ---------------- | ------------------------------------------------------------------------------------------------------- |
| Animated GIF → video           | normal       | `animated-video` | Frames keep their delays; repeat count or minimum length; transparency flattened; even sizes            |
| Audio → video, still picture   | normal       | `audio-video`    | Cover art by default, else a colour or an attached picture; audio copied when the container can hold it |
| Video → one frame              | normal       | `video-frames`   | Poster frame at a chosen time                                                                           |
| Video → contact sheet          | experimental | `video-frames`   | Grid, filmstrip or column, timestamps, header, keyframe-only sampling                                   |
| Audio → waveform / spectrogram | experimental | `audio-image`    | PNG, JPEG, WebP, and SVG for the waveform; pure rasteriser and FFT, unit-tested                         |
| Images → video or GIF          | experimental | `image-sequence` | Timelapse or slideshow, natural / EXIF / added order, dissolve, fit, frame presets                      |

Foundations that came with them: the **experimental switch** (`settings.experimental`, remembered
in `localStorage`, filters handlers marked `experimental`), **attachments** on a job (a companion
picture), **sequence jobs** (several images folded into one job; only `accepts: 'sequence'`
handlers see them), and **audio-only MP4/MOV re-classified as M4A** once the probe finds no video
track.

## Next: cheap and clearly useful

- **Animated WebP and APNG as inputs** for the animated → video path. `ImageDecoder` already
  decodes them; the blocker is that targets are chosen by MIME before the probe knows whether a
  PNG or WebP is animated. Needs facts-aware targets (a handler `accepts` predicate over facts, and
  a re-plan when the probe lands, like the audio-only MP4 refinement).
- **Video → animated WebP and APNG.** Muxing is chunk assembly around per-frame encodes the app
  already has (`ANIM`/`ANMF` for WebP, `acTL`/`fcTL`/`fdAT` for PNG). "GIF with real alpha and
  24-bit colour"; also GIF → animated WebP/APNG through the same writers.
- **Options rather than converters:** mute (drop the audio track), rotate, flip and crop
  (mediabunny's `Conversion` does them natively), loudness normalisation for audio (two passes
  over PCM), video → a ZIP of every Nth frame (fflate is already there).
- **Two-hop plans in the planner** (SVG → PNG → ICO, GIF → WebP frames): one change unlocks many
  pairs; AIFF through WAV is already a manual instance.
- **Formats:** JPEG XL through jSquash (decode and encode), QOI (tiny), PSD → PNG through
  `@webtoon/psd`, SRT ↔ VTT as pure functions.
- **Audio-only WebM and MKV** get the same re-classification as MP4/MOV once there is an audio
  MIME to give them (there is none in `FORMATS` today); until then they stay "video" and their
  video → video remux copies the audio track only.

## Later: worth doing, needs a decision or more work

- **PDF.** Images → PDF is a few hundred lines with no dependency (JPEG streams wrapped in a
  PDF). PDF → images needs pdf.js, a large but offline-safe dependency. Both are top requests for
  any converter; the decision is whether documents are in scope for a media converter.
- **Audio → video visualiser** (bars, waveform moving with the sound): the still-picture path
  at 24 fps or more. Behind the experimental switch when it comes; it turns a one-minute encode
  into a real one.
- **Speed change and burn-in subtitles** through ffmpeg (`setpts`/`atempo`; libass is in the
  core but a font must be bundled).
- **Video concat** as a sequence job for videos: packet append when codecs match, otherwise a
  re-encode.
- **Stereo split** into two mono files (a ZIP), and **silence trim**.
- **Fonts:** TTF/OTF → WOFF2 needs a brotli wasm; could seed a "developer formats" group.
- **Manual ordering of sequences** (drag to reorder) and thumbnails on the sequence card.
- **Previews in the drawer** for the experimental conversions: a waveform from the first ten
  seconds, a sheet layout mock, the cover frame with the title, drawn on the main thread.
- **PNG → SVG tracing** (a gimmick, but people ask).

## Skip, and why

- **Reverse video:** the whole file in memory.
- **Stabilisation:** not in the ffmpeg core.
- **DOCX / HTML → PDF:** needs a layout engine.
- **Camera RAW:** libraw wasm is heavy; revisit if asked for.
- **AI upscaling:** model downloads against the lightweight, self-hosted ethos.
