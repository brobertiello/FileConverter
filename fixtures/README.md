# Fixtures

One small sample per format, plus the awkward cases the handoff (§11) calls out. Unit tests read
these from disk; Playwright tests upload them through the real file input. Keep each file as small
as the case allows, and never add anything with personal data (strip GPS and faces).

## Present

| File | Purpose |
|---|---|
| `images/pixel.png` | 1×1 PNG. Baseline magic-byte detection and the canvas conversion smoke test. |
| `images/mislabeled-png.jpg` | Same bytes named `.jpg`. Proves detection trusts bytes over the extension. |

## Still needed

Images

- [ ] JPEG with EXIF orientation ≠ 1 (portrait photo shot on a phone)
- [ ] JPEG tagged Display P3 (colour-management checks)
- [ ] PNG with alpha (alpha → JPEG fill warning)
- [ ] HEIC with EXIF orientation ≠ 1
- [ ] HEIC Live Photo pair (`IMG_xxxx.HEIC` + `IMG_xxxx.MOV`) — the sidecar must be ignored gracefully
- [ ] Animated GIF and animated WebP (first-frame warning until animation ships)
- [ ] SVG with an XML prologue and a `<!DOCTYPE>` (sniffing edge cases)
- [ ] Multi-size ICO
- [ ] TIFF (decode-only path)
- [ ] BMP, AVIF, WebP (one each)

Audio

- [ ] MP3 with ID3v2 tags and embedded album art (tag preservation)
- [ ] WAV 16-bit stereo, WAV 24-bit mono
- [ ] FLAC with tags
- [ ] M4A (AAC), OGG (Vorbis), Opus, AIFF

Video

- [ ] MOV with H.264 video and rotation metadata (the flagship remux path must keep rotation)
- [ ] MP4 with H.264 + AAC
- [ ] MP4 with H.265
- [ ] WebM (VP9 + Opus)
- [ ] MKV with two audio tracks and a subtitle track (dropped-track warning)
- [ ] AVI with a legacy codec (forces a full ffmpeg transcode)
- [ ] Short clip suitable for video → GIF (≤ 3 s, ≤ 480 px wide)

Generating these locally with ffmpeg/ImageMagick is fine as long as the result exercises the
property listed. Note the command used in this README next to the file when you add it.
