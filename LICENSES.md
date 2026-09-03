# Third-party licenses

The project itself is licensed under the **GNU AGPL-3.0** (see `LICENSE`). This file lists every
library that ships to the browser, with its license, so the copyleft story stays verifiable.
Build-only tooling (Vite, TypeScript, ESLint, Vitest, Playwright, Tailwind) is MIT and not listed.

Update this table in the same change that adds or removes a runtime dependency.

## Shipped today

| Package                       | Purpose                                   | License of the package | Bundled native code                                        |
| ----------------------------- | ----------------------------------------- | ---------------------- | ---------------------------------------------------------- |
| react, react-dom              | UI                                        | MIT                    | —                                                          |
| react-router-dom              | routing                                   | MIT                    | —                                                          |
| motion                        | animation (Framer Motion)                 | MIT                    | —                                                          |
| zustand                       | job queue state                           | MIT                    | —                                                          |
| comlink                       | worker RPC                                | Apache-2.0             | —                                                          |
| file-type                     | magic-byte detection                      | MIT                    | —                                                          |
| fflate                        | ZIP for batch download, zlib for PNG iCCP | MIT                    | —                                                          |
| @jsquash/jpeg                 | JPEG encode/decode with quality control   | Apache-2.0             | MozJPEG (BSD-3-Clause / IJG)                               |
| @jsquash/png, @jsquash/oxipng | PNG encode/decode/optimise                | Apache-2.0             | lodepng-based encoder (MIT), oxipng (MIT)                  |
| @jsquash/webp                 | WebP encode/decode                        | Apache-2.0             | libwebp (BSD-3-Clause)                                     |
| @jsquash/avif                 | AVIF encode/decode                        | Apache-2.0             | libavif (BSD-2-Clause), libaom (BSD-2-Clause + AOM patent) |
| @jsquash/resize               | Lanczos resizing                          | Apache-2.0             | squoosh resize (Apache-2.0)                                |
| libheif-js                    | HEIC/HEIF decode                          | LGPL-3.0               | libheif (LGPL-3.0), libde265 (LGPL-3.0)                    |
| gifenc                        | GIF and video→GIF encode                  | MIT                    | —                                                          |
| utif                          | TIFF decode                               | MIT                    | —                                                          |
| mediabunny                    | demux, remux, mux, WebCodecs conversion   | MPL-2.0                | —                                                          |

Notes

- libheif is decode-only here, so no HEVC _encoder_ ships; HEIC encoding stays behind the closed
  `heic-encode` legal gate regardless.
- The jSquash wrappers are Apache-2.0 (they derive from Squoosh); the codec binaries inside them
  carry their own permissive licenses, listed per row.
- The LGPL libheif build is loaded as a separate lazily-fetched chunk, which keeps the LGPL
  "replaceable component" expectation honest in practice.

## Planned (verify the exact license of the version you install)

| Package                       | Purpose                               | License of the wrapper | Bundled native code                                                       |
| ----------------------------- | ------------------------------------- | ---------------------- | ------------------------------------------------------------------------- |
| mediabunny                    | demux, remux, mux; WebCodecs pipeline | MPL-2.0                | —                                                                         |
| @mediabunny/mp3-encoder       | MP3 encode                            | MPL-2.0                | LAME (LGPL-2.1)                                                           |
| @ffmpeg/ffmpeg, @ffmpeg/util  | ffmpeg.wasm loader                    | MIT                    | —                                                                         |
| @ffmpeg/core-mt, @ffmpeg/core | ffmpeg.wasm binaries                  | MIT loader             | FFmpeg with x264/x265 (**GPL-2.0+**); LGPL variant available without them |

- Bundling the GPL ffmpeg core is what makes the whole distributed work GPL-family; AGPL-3.0 is
  compatible and is the project license. Switching to the LGPL core would allow a permissive
  project license (handoff §8, open question 2).
- Patent-encumbered _capabilities_ (HEVC, AAC, HEIC encode) are a separate matter from licenses and
  are controlled by `src/config/legal.ts`.
