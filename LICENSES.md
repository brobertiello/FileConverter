# Third-party licenses

The project itself is licensed under the **GNU AGPL-3.0** (see `LICENSE`). This file lists every
library that ships to the browser, with its license, so the copyleft story stays verifiable.
Build-only tooling (Vite, TypeScript, ESLint, Vitest, Playwright, Tailwind) is MIT and not listed.

Update this table in the same change that adds or removes a runtime dependency.

## Shipped today

| Package                       | Purpose                                        | License of the package | Bundled native code                                        |
| ----------------------------- | ---------------------------------------------- | ---------------------- | ---------------------------------------------------------- |
| react, react-dom              | UI                                             | MIT                    | —                                                          |
| react-router-dom              | routing                                        | MIT                    | —                                                          |
| motion                        | animation (Framer Motion)                      | MIT                    | —                                                          |
| zustand                       | job queue state                                | MIT                    | —                                                          |
| comlink                       | worker RPC                                     | Apache-2.0             | —                                                          |
| file-type                     | magic-byte detection                           | MIT                    | —                                                          |
| fflate                        | ZIP for batch download, zlib for PNG iCCP      | MIT                    | —                                                          |
| @jsquash/jpeg                 | JPEG encode/decode with quality control        | Apache-2.0             | MozJPEG (BSD-3-Clause / IJG)                               |
| @jsquash/png, @jsquash/oxipng | PNG encode/decode/optimise                     | Apache-2.0             | lodepng-based encoder (MIT), oxipng (MIT)                  |
| @jsquash/webp                 | WebP encode/decode                             | Apache-2.0             | libwebp (BSD-3-Clause)                                     |
| @jsquash/avif                 | AVIF encode/decode                             | Apache-2.0             | libavif (BSD-2-Clause), libaom (BSD-2-Clause + AOM patent) |
| @jsquash/resize               | Lanczos resizing                               | Apache-2.0             | squoosh resize (Apache-2.0)                                |
| libheif-js                    | HEIC/HEIF decode                               | LGPL-3.0               | libheif (LGPL-3.0), libde265 (LGPL-3.0)                    |
| gifenc                        | GIF and video→GIF encode                       | MIT                    | —                                                          |
| gifuct-js                     | GIF frame decode where ImageDecoder is missing | MIT                    | —                                                          |
| js-binary-schema-parser       | dependency of gifuct-js (binary parsing)       | MIT                    | —                                                          |
| utif                          | TIFF decode                                    | MIT                    | —                                                          |
| mediabunny                    | demux, remux, mux, WebCodecs conversion        | MPL-2.0                | —                                                          |
| @mediabunny/mp3-encoder       | MP3 encode                                     | MPL-2.0                | LAME (LGPL-2.1), loaded as a separate lazy chunk           |
| @ffmpeg/ffmpeg, @ffmpeg/util  | ffmpeg.wasm loader and worker bridge           | MIT                    | —                                                          |
| @ffmpeg/core-mt, @ffmpeg/core | ffmpeg.wasm binaries (fallback converter)      | MIT (wrapper)          | FFmpeg **GPL-2.0-or-later** build, see below               |

Notes

- libheif is decode-only here, so no HEVC _encoder_ ships; HEIC encoding stays behind the closed
  `heic-encode` legal gate regardless.
- The jSquash wrappers are Apache-2.0 (they derive from Squoosh); the codec binaries inside them
  carry their own permissive licenses, listed per row.
- The LGPL libheif build is loaded as a separate lazily-fetched chunk, which keeps the LGPL
  "replaceable component" expectation honest in practice.

## The ffmpeg.wasm cores

Both cores (multithreaded for cross-origin-isolated pages, single-threaded otherwise) are the
stock 0.12.10 builds. Their embedded configure line reads:
`--enable-gpl --enable-libx264 --enable-libx265 --enable-libvpx --enable-libmp3lame
--enable-libopus --enable-libvorbis --enable-libtheora --enable-libwebp --enable-libass
--enable-libfreetype --enable-libfribidi --enable-libzimg --enable-zlib`, which bundles:

| Library                                        | License          |
| ---------------------------------------------- | ---------------- |
| FFmpeg (with --enable-gpl)                     | GPL-2.0-or-later |
| x264, x265                                     | GPL-2.0-or-later |
| libvpx, libopus, libvorbis, libtheora, libwebp | BSD-3-Clause     |
| LAME                                           | LGPL-2.1         |
| libass                                         | ISC              |
| FreeType, FriBidi                              | FTL / LGPL-2.1   |
| zimg, zlib                                     | WTFPL / zlib     |

- Bundling the GPL ffmpeg core is what makes the whole distributed work GPL-family; AGPL-3.0 is
  compatible and is the project license. Switching to an LGPL core (no x264/x265) would allow a
  permissive project license (handoff §8, open question 2), at the cost of H.264/H.265 output on
  the fallback path.
- The cores ship as separate content-hashed assets (about 32 MB each) that are fetched only when
  the planner picks the ffmpeg handler, never on page load.
- Patent-encumbered _capabilities_ (HEVC, AAC, HEIC encode) are a separate matter from licenses and
  are controlled by `src/config/legal.ts`; the ffmpeg handler honours the same gates.
