# Performance notes

Numbers for the portfolio write-up, produced by `npm run bench` (`tests/bench/bench.spec.ts`). The
benchmark synthesises a 10-second, 640×360, 30 fps clip (300 frames of a moving square and a frame
counter, plus a tone) in the page with WebCodecs, then pushes it through each engine. Times run
from the Convert click to the card reporting "done", so they include worker start-up, module
loading and UI overhead: about one second of floor on this machine, which is what the stream copy
shows. Frame rates are simply 300 frames divided by that wall-clock time.

Machine: Windows 11, 16 logical cores, Playwright's Chromium 151 (hardware WebCodecs available).
2026-09-03, version 1.0.0-rc.1.

| Job                                  | Engine                                  | Time  | Throughput | Output |
| ------------------------------------ | --------------------------------------- | ----- | ---------- | ------ |
| MP4 H.264 → MOV, stream copy         | mediabunny remux                        | 1.1 s | 271 fps    | 214 KB |
| WebM VP9 → MP4 H.264                 | mediabunny + WebCodecs                  | 1.2 s | 252 fps    | 253 KB |
| MP4 H.264 → WebM VP9                 | mediabunny + WebCodecs                  | 2.3 s | 132 fps    | 320 KB |
| MP4 → GIF, 12 fps, 480 px            | WebCodecs frames + gifenc               | 2.3 s | 131 fps    | 473 KB |
| MP4 → MP3 192 kbps                   | WebCodecs AAC decode + LAME (wasm)      | 1.8 s | —          | 238 KB |
| WebM VP9 → AVI (MPEG-4 part 2 + MP3) | ffmpeg.wasm, cold (core load included)  | 2.3 s | 130 fps    | 658 KB |
| AVI → MP4 H.264                      | ffmpeg.wasm libx264 veryfast, 4 threads | 2.8 s | 107 fps    | 250 KB |
| AVI → WebM VP8                       | ffmpeg.wasm libvpx, 1 thread            | 5.4 s | 55 fps     | 451 KB |
| AVI → GIF, 12 fps, 480 px            | ffmpeg.wasm palettegen                  | 2.3 s | 131 fps    | 480 KB |
| AVI → MP3 192 kbps                   | ffmpeg.wasm libmp3lame                  | 1.6 s | —          | 239 KB |

## What the numbers say

- **Re-encoding H.264 with WebCodecs is about 2.5× faster than libx264 in WebAssembly** on the
  same content (1.2 s versus 2.8 s), and the gap is mostly encoder time: the native path decodes
  and encodes in hardware, the fallback decodes and encodes in software. The handoff's own
  measurement (~800 fps versus ~12 fps) was on a longer, larger clip where fixed overhead
  disappears; the ratio here is smaller because a 10-second clip at 640×360 is still overhead
  bound at these speeds.
- **VP9/VP8 in ffmpeg.wasm is the slow corner.** libvpx has to run single-threaded (its VP9
  encoder crashes or hangs in this build, so WebM gets VP8), which lands at 55 fps. WebCodecs
  VP9 manages 132 fps for a better codec.
- **Stream copies are limited by the UI floor.** MP4 → MOV moves 300 frames in the same second
  that the page needs to start a worker and load the handler; real files of hundreds of megabytes
  copy at disk speed, which is the point of remux-first.
- **The ffmpeg core load costs about a second on localhost** (32 MB from the HTTP cache; the first
  ever visit downloads it) and nothing afterwards: the "cold" AVI encode is only 0.7 s slower than
  the warm one. The service worker keeps the cores after first use, so a later visit skips the
  download entirely.
- **Audio is cheap either way.** LAME in WebAssembly and libmp3lame inside ffmpeg finish 10 seconds
  of audio in well under two seconds; the in-house FLAC encoder is comparable.

## Caveats

- One run, one machine, wall-clock at UI granularity (about 100 ms). Good for ratios, not for
  absolute claims.
- Hardware WebCodecs varies wildly between machines and browsers; Linux CI Chromium has no H.264
  or AAC at all, which is why those tests probe and skip.
- The synthetic clip compresses far better than camera footage (flat colours, few edges), so the
  output sizes are not representative of real videos.
