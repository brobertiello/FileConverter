# Third-party licenses

The project itself is licensed under the **GNU AGPL-3.0** (see `LICENSE`). This file lists every
library that ships to the browser, with its license, so the copyleft story stays verifiable.
Build-only tooling (Vite, TypeScript, ESLint, Vitest, Playwright, Tailwind) is MIT and not listed.

Update this table in the same change that adds or removes a runtime dependency.

## Shipped today

| Package          | Purpose                   | License    |
| ---------------- | ------------------------- | ---------- |
| react, react-dom | UI                        | MIT        |
| motion           | animation (Framer Motion) | MIT        |
| zustand          | job queue state           | MIT        |
| comlink          | worker RPC                | Apache-2.0 |
| file-type        | magic-byte detection      | MIT        |
| fflate           | ZIP for batch download    | MIT        |

## Planned (verify the exact license of the version you install)

| Package                       | Purpose                                 | License of the wrapper | Bundled native code                                                       |
| ----------------------------- | --------------------------------------- | ---------------------- | ------------------------------------------------------------------------- |
| mediabunny                    | demux, remux, mux; WebCodecs pipeline   | MPL-2.0                | —                                                                         |
| @mediabunny/mp3-encoder       | MP3 encode                              | MPL-2.0                | LAME (LGPL-2.1)                                                           |
| @jsquash/jpeg                 | JPEG encode/decode with quality control | MIT                    | mozjpeg (BSD-3-Clause)                                                    |
| @jsquash/png, @jsquash/oxipng | PNG encode/decode/optimise              | MIT                    | oxipng (MIT), lodepng (zlib)                                              |
| @jsquash/webp                 | WebP encode/decode                      | MIT                    | libwebp (BSD-3-Clause)                                                    |
| @jsquash/avif                 | AVIF encode/decode                      | MIT                    | libavif (BSD-2-Clause), aom (BSD-2-Clause + AOM patent grant)             |
| @jsquash/resize               | high-quality resize                     | MIT                    | —                                                                         |
| heic-to                       | HEIC/HEIF decode                        | MIT                    | libheif (LGPL-3.0), libde265 (LGPL-3.0)                                   |
| exifr                         | EXIF/ICC read (orientation, GPS strip)  | MIT                    | —                                                                         |
| gifenc                        | GIF encode                              | MIT                    | —                                                                         |
| utif                          | TIFF decode                             | MIT                    | —                                                                         |
| @ffmpeg/ffmpeg, @ffmpeg/util  | ffmpeg.wasm loader                      | MIT                    | —                                                                         |
| @ffmpeg/core-mt, @ffmpeg/core | ffmpeg.wasm binaries                    | MIT loader             | FFmpeg with x264/x265 (**GPL-2.0+**); LGPL variant available without them |

Notes

- Bundling the GPL ffmpeg core is what makes the whole distributed work GPL-family; AGPL-3.0 is
  compatible and is the project license. Switching to the LGPL core would allow a permissive
  project license (handoff §8, open question 2).
- Patent-encumbered _capabilities_ (HEVC, AAC, HEIC encode) are a separate matter from licenses and
  are controlled by `src/config/legal.ts`.
