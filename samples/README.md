# Samples

A pack for trying the app by hand: drop any of these onto the page. Everything is synthetic, drawn
and synthesised by `tests/samples/make-samples.spec.ts` in a real browser, so nothing here carries
a licence, a face or a location that matters. The two HEIC files are the exception: no browser can
write HEIC, so they are libheif's test images, the same ones `fixtures/` uses.

`npm run samples` regenerates the lot in about a minute (Chromium with H.264 and AAC encoders, which
Chrome has on Windows and macOS). The scenes are seeded, so the pictures come out the same every
time; the encoded bytes can differ between browser versions. `fixtures/` stays tiny and is for the
tests; this folder is for people.

## Pictures (`images/`)

| File                         | What it is                                                                   | Worth trying                                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `photo-24mp.jpg`             | 6000×4000 dusk-lake scene, 1.5 MB, camera-style EXIF                          | AVIF gets the "slow" note before converting (over 12 MP); resize; the biggest decode in the pack             |
| `photo-12mp.jpg`             | 4032×3024, the size of a phone photo, 1.0 MB, EXIF                            | WebP/AVIF/PNG comparisons; the properties panel's megapixel and EXIF rows                                    |
| `photo-web.jpg`              | 1600×1200, 160 KB                                                             | A quick everyday conversion                                                                                 |
| `photo-portrait-gps-p3.jpg`  | 2000×1500 pixels tagged orientation 6 (shows as a 1500×2000 portrait), GPS, Display P3 ICC | Orientation is baked in; GPS is stripped unless you opt in; the ICC profile is carried; watch the warnings |
| `photo.webp`                 | 2000×1500 lossy WebP                                                          | WebP as a source                                                                                            |
| `photo-web.avif`             | 1600×1200 AVIF made by the app's own encoder                                  | AVIF decode                                                                                                 |
| `graphic-1080p.png`          | 1920×1080 flat dashboard, 130 KB                                              | The kind of picture PNG is for: compare WebP and AVIF sizes and quality                                      |
| `logo-alpha.png`             | 1024×1024 icon on a transparent background with a soft shadow                 | JPEG and BMP flatten onto a background colour (with a warning); GIF gets 1-bit alpha; make an ICO            |
| `logo-alpha.webp`            | The same with WebP alpha                                                      |                                                                                                             |
| `icon.ico`                   | 16, 32, 48 and 256 px entries                                                 | ICO as a source                                                                                             |
| `photo-640.bmp`              | 640×480 24-bit BMP                                                            |                                                                                                             |
| `photo-512.tif`              | 512×384 uncompressed RGBA TIFF                                                | Decoded by the app, not the browser                                                                         |
| `photo-256-colours.gif`      | 800×600 still GIF                                                             |                                                                                                             |
| `bouncing-ball.gif`          | 320×240, 60 frames, a 3 s loop                                                | GIF → MP4/WebM (the "draw" mode), the repeat option, GIF → GIF                                               |
| `spinner-transparent.gif`    | 160×160, 24 frames with transparency                                          | Transparent frames onto a background colour when they become video                                          |
| `illustration.svg`           | 800×600 with gradients, polygons and text                                     | Rasterised on the main thread                                                                               |
| `icon-viewbox-only.svg`      | A viewBox and no size                                                         | The raster-width option decides the output size                                                             |
| `heic-opaque.heic`           | Real HEVC-coded HEIC (libheif test data)                                      | HEIC decode                                                                                                 |
| `heic-alpha.heic`            | Real HEIC with an alpha plane (libheif test data)                             |                                                                                                             |

## Sounds (`audio/`)

All the music is the same 100 bpm loop (C–G–Am–F with a pad, a bass, a kick, a hat and an arpeggio
that alternates sides), so waveforms and spectrograms have some structure.

| File                   | What it is                                                                     | Worth trying                                                                     |
| ---------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| `music-tagged.wav`     | 8 s, 16-bit 44.1 kHz stereo, ID3 tags and cover art inside the WAV             | The artwork shows as the preview; MP3, FLAC and M4A keep the tags and the picture |
| `music-24bit-48k.wav`  | 4 s, 24-bit 48 kHz stereo                                                      | The PCM format and sample-rate options                                           |
| `voice-mono-22k.wav`   | 6 s, mono 22.05 kHz, a syllable-like buzz                                      | Channel and rate options; MP3's MPEG sample rates                                |
| `music.mp3`            | 24 s MP3 made by the app from the tagged WAV, tags and art kept                | MP3 as a source; the waveform and artwork previews                               |
| `music-tagged.flac`    | 8 s FLAC made by the app's own encoder, tags and picture kept                  |                                                                                  |
| `music.m4a`            | 24 s AAC at 128 kbps with tags and art                                         | Stream copy into MP4/MOV; audio → video with `cover-art.jpg` as the picture      |
| `music.opus`           | 24 s Opus in Ogg with tags and art                                             | Stream copy into WebM/MKV                                                        |
| `music-vorbis.ogg`     | 8 s Vorbis in Ogg, made by the app's ffmpeg path; tags kept, no picture         | Vorbis decode                                                                    |
| `music-raw.aac`        | 8 s raw ADTS AAC made by the app, with the tags and picture in an ID3 header    | A container-less source                                                          |
| `music.aiff`           | 6 s AIFF, 16-bit                                                               | Bridged through WAV                                                              |
| `cover-art.jpg`        | 600×600, the artwork embedded above                                            | The companion picture for audio → video                                          |

## Clips (`video/`)

Every clip shows the same motion scene: a drifting gradient, three balls, a spinner, a timecode,
a frame counter and a progress bar, so a wrong frame rate, a dropped frame or a baked rotation is
visible at a glance. Audio is the music loop at 48 kHz.

| File                          | What it is                                                                | Worth trying                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `clip-720p-h264-aac.mp4`      | 10 s, 1280×720, 30 fps, H.264 1.5 Mbps + AAC, 2.0 MB                       | MOV/MKV are a stream copy; WebM re-encodes to VP9; GIF, a frame, a contact sheet, MP3 from the audio        |
| `clip-480p-vp9-opus.webm`     | 10 s, 854×480, VP9 + Opus                                                 | MP4 re-encodes to H.264; MKV is a copy                                                                      |
| `clip-360p-av1.mp4`           | 5 s, 640×360, AV1 + AAC                                                   | AV1 decode; AV1 copies straight into WebM                                                                   |
| `clip-rotated-90.mov`         | 1280×720 pixels with a 90° rotation flag: plays as 720×1280 portrait       | MP4 keeps the flag (copy); WebM has no flag, so re-encoding bakes the rotation; sizes are in display space  |
| `clip-portrait-9x16.webm`     | 5 s, 540×960, real portrait pixels                                        | Portrait without a flag, for comparison with the MOV                                                        |
| `clip-two-audio-tracks.mkv`   | 8 s, VP9 + "Music" (stereo, English) + "Commentary" (mono beeps, Spanish)  | What each target does with the second track; the warnings say                                              |
| `clip-silent.mp4`             | 5 s, no audio track                                                       | Audio targets are refused before converting ("No audio")                                                    |
| `clip-45s-360p.mp4`           | 45 s, 640×360, 24 fps, 2.5 MB                                              | GIF is capped at 30 s, said up front; the longest transcode in the pack                                     |
| `clip-tiny-2s.mp4`            | 2 s, 320×240, 75 KB                                                       | The quickest smoke test                                                                                     |
| `clip-legacy-mpeg4-mp3.avi`   | MPEG-4 part 2 + MP3 in AVI, made by the app's ffmpeg path from the WebM    | Nothing lighter reads it, so every target shows the "ffmpeg fallback" engine                                |

## Sequence (`sequence/`)

Twenty-four 480×270 JPEG frames of the motion scene at 12 fps (two seconds). Turn on the
experimental switch at the bottom of the page, add the folder, tick the frames and use Combine to make a video
or a GIF; the order, frame rate, fit and crossfade options live in the inspector.

## Edge cases (`edge/`)

| File                 | What happens                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| `81-megapixels.png`  | 9000×9000 (a real, decodable PNG of colour bands, 260 KB). Over the 80 MP limit, so the checks block it before converting; too big for a preview, so it keeps its glyph |
| `png-named-as.jpg`   | PNG bytes with a `.jpg` name. Detection trusts the bytes and says so                                       |
| `not-media.txt`      | Refused as something the app cannot convert                                                                |

## Not in the pack

Inputs the app accepts but a browser cannot write: WMV/ASF, FLV, MPEG-1/2, 3GP, OGV (Theora) and
WMA all need a file from elsewhere (the generator would add an HEVC clip if the browser it ran in
could encode one; this one could not). Also still wanted, as in `fixtures/README.md`: animated
WebP and APNG, multi-page TIFF, a camera JPEG with a large MakerNote, and an iPhone HEIC or Live
Photo pair. The ffmpeg size gates (a warning above 200 MB, a refusal above 500 MB) need files far
bigger than a repository should hold; any long screen recording will do.
