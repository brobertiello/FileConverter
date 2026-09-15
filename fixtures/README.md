# Fixtures

One small sample per format, plus the awkward cases the handoff (§11) calls out. Unit tests read
these from disk; Playwright tests upload them through the real file input. Keep each file as small
as the case allows, and never add anything with personal data (strip GPS and faces). For trying
the app by hand, use the bigger and more varied pack in `samples/` instead (`npm run samples`).

## Generated (`npm run fixtures`)

`tests/generate/make-fixtures.spec.ts` draws a 64×48 test pattern (red top-left, green
top-right, blue bottom-left, transparent→white gradient bottom-right) in a real browser and
writes it out through the browser's encoders and this repo's metadata writers. Re-run it after
changing the writers; the outputs are committed so tests do not depend on it.

| File                                   | Purpose                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------ |
| `images/pattern.png`                   | PNG with alpha (alpha → JPEG/BMP flattening, GIF 1-bit transparency)                       |
| `images/pattern-p3-exif.png`           | Same, with an eXIf chunk and a Display P3 iCCP profile                                     |
| `images/pattern.jpg`                   | Plain JPEG                                                                                 |
| `images/portrait-orientation6-p3-gps.jpg` | JPEG tagged orientation 6 with GPS and a P3 profile: the metadata-policy fixture         |
| `images/pattern.webp`, `pattern-exif.webp` | WebP without and with an EXIF chunk (VP8X layout)                                        |
| `images/pattern.avif`                  | AVIF produced by the app's own encoder                                                     |
| `images/pattern.bmp`                   | 24-bit BMP                                                                                 |
| `images/pattern.ico`                   | Single 32×32 PNG-compressed ICO entry                                                      |
| `images/static.gif`, `animated.gif`    | Still and two-frame animated GIF (first-frame warning)                                     |
| `images/pattern.tif`                   | Uncompressed RGBA TIFF                                                                     |
| `images/shapes.svg`, `unsized.svg`     | SVG with a declared size (and text), and a viewBox-only SVG                                |

## Video (`npm run fixtures`)

`tests/generate/make-video-fixtures.spec.ts` encodes 2-second, 320×240, 15 fps clips (a moving
square, a frame counter, a sine tone) with WebCodecs and muxes them with mediabunny inside the
browser. H.264/AAC fixtures need a browser with those encoders (Chromium on Windows/macOS has
them; regenerate in Chrome if a Linux build refuses).

| File                         | Purpose                                                        |
| ---------------------------- | -------------------------------------------------------------- |
| `video/clip-h264.mp4`        | H.264 + AAC MP4                                                |
| `video/clip-rotated.mov`     | Same codecs in MOV with a 90° rotation flag: the remux fixture |
| `video/clip-vp9.webm`        | VP9 + Opus WebM (decodable in every Chromium build)            |
| `video/clip-two-audio.mkv`   | VP9 + two Opus tracks in Matroska                              |
| `video/clip-legacy.avi`      | MPEG-4 part 2 (xvid) + MP3 in AVI, made by the app's own ffmpeg handler from the WebM clip (`make-ffmpeg-fixtures.spec.ts`) |

## Audio (`npm run fixtures`)

`tests/generate/make-audio-fixtures.spec.ts` synthesises a one-second stereo tone (440 Hz left,
554 Hz right, a click at 0.5 s) and muxes it with mediabunny in the browser, then runs two files
through the app so the shipped encoders produce the MP3 and FLAC samples.

| File                        | Purpose                                                    |
| --------------------------- | ---------------------------------------------------------- |
| `audio/tone.wav`            | 16-bit stereo PCM                                          |
| `audio/tone-tagged.wav`     | Same, with ID3 tags and a PNG cover in the WAV             |
| `audio/tone-art.m4a`        | AAC with tags and cover art (needs an AAC encoder to regen) |
| `audio/tone.opus`           | Opus in Ogg with tags                                      |
| `audio/tone.aiff`           | Derived from `tone.wav` by the AIFF writer                  |
| `audio/tone-tagged.mp3`     | LAME MP3 produced by the app from `tone-tagged.wav`         |
| `audio/tone.flac`           | FLAC produced by the app's own encoder from `tone.wav`      |

## Hand-picked

| File                                  | Purpose                                                                           | Source                                                      |
| ------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `images/pixel.png`                    | 1×1 PNG, baseline detection                                                       | generated                                                   |
| `images/mislabeled-png.jpg`           | Same bytes named `.jpg`: detection trusts bytes over the extension                | generated                                                   |
| `images/rainbow-451x461.heic`         | Real HEVC-coded HEIC, opaque                                                      | libheif test data (strukturag/libheif, `tests/data`)        |
| `images/with-alpha-512x512.heic`      | Real HEIC with an alpha plane                                                     | libheif test data (strukturag/libheif, `tests/data`)        |

## Still wanted

These need a real device and are for manual QA until someone contributes a stripped sample:

- [ ] iPhone HEIC with EXIF orientation ≠ 1 and a Display P3 `colr` box (checks that libheif's
      `irot` handling and the ICC carry-over agree on a real photo)
- [ ] HEIC Live Photo pair (`IMG_xxxx.HEIC` + `IMG_xxxx.MOV`)
- [ ] A camera JPEG with a large MakerNote (EXIF rewrite under real-world tag soup)
- [ ] Animated WebP and APNG
- [ ] Multi-page and LZW/Deflate-compressed TIFF
- [ ] Audio and video samples (phases 2 and 3): MP3 with album art, WAV 16/24-bit, FLAC, M4A,
      OGG, Opus, AIFF, MOV with rotation metadata, MP4 H.264/H.265, WebM, MKV with two audio
      tracks, AVI with a legacy codec (done: `video/clip-legacy.avi`)
