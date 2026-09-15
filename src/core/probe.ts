import { animationSeconds, walkGif } from '../handlers/image/shared/gif-walk';
import { readImageMetadata } from '../handlers/image/shared/metadata';
import { parseExif } from '../handlers/image/shared/metadata/exif';
import {
  describeIcc,
  exifGpsPosition,
  summarizeExif,
} from '../handlers/image/shared/metadata/summary';
import {
  readU16BE,
  readU16LE,
  readU32BE,
  readU32LE,
} from '../handlers/image/shared/metadata/bytes';
import type { FileFacts, ImageFacts, MediaFacts, Presence } from './facts';
import { formatForMime } from './formats';
import type { ConvertInput, MimeType } from './types';

/**
 * Worker-side inspection of a file the user just added: what it contains, so the options
 * drawer can show each property and its fate. Cheap by design: container headers only for
 * images, mediabunny's lazy reader for audio and video. Nothing here decodes pixels or samples.
 */

const SIGNATURE_GIF_GCE = [0x21, 0xf9, 0x04] as const;

/** Whether the image has transparency, from container headers alone. */
export function sniffAlpha(bytes: Uint8Array, mime: MimeType): Presence {
  switch (mime) {
    case 'image/png': {
      // IHDR colour type: 4 (grey + alpha) and 6 (RGBA) carry an alpha channel; tRNS adds one.
      const colourType = bytes[25];
      if (colourType === 4 || colourType === 6) return 'present';
      let offset = 8;
      while (offset + 8 <= bytes.length) {
        const length = readU32BE(bytes, offset);
        const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
        if (type === 'tRNS') return 'present';
        if (type === 'IDAT' || type === 'IEND') break;
        offset += 12 + length;
      }
      return 'absent';
    }
    case 'image/webp': {
      const chunk = String.fromCharCode(...bytes.subarray(12, 16));
      if (chunk === 'VP8X') return (bytes[20]! & 0x10) !== 0 ? 'present' : 'absent';
      if (chunk === 'VP8L') return (bytes[24]! & 0x10) !== 0 ? 'present' : 'absent';
      return 'absent';
    }
    case 'image/gif': {
      for (let i = 0; i + 4 < bytes.length; i++) {
        if (
          bytes[i] === SIGNATURE_GIF_GCE[0] &&
          bytes[i + 1] === SIGNATURE_GIF_GCE[1] &&
          bytes[i + 2] === SIGNATURE_GIF_GCE[2]
        ) {
          if ((bytes[i + 3]! & 0x01) !== 0) return 'present';
        }
      }
      return 'absent';
    }
    case 'image/bmp':
      // 32-bit BMPs may carry alpha; nothing in the header says whether it is used.
      return bytes.length > 30 && readU16LE(bytes, 28) === 32 ? 'unknown' : 'absent';
    case 'image/jpeg':
      return 'absent';
    case 'image/svg+xml':
    case 'image/x-icon':
      return 'present';
    default:
      // AVIF, HEIC and TIFF store alpha in ways that need a real parse; the pipeline finds out.
      return 'unknown';
  }
}

/** True when the EXIF block carries an IFD1 with an embedded thumbnail. */
export function exifHasThumbnail(tiff: Uint8Array): boolean {
  if (tiff.length < 8) return false;
  const le = tiff[0] === 0x49 && tiff[1] === 0x49;
  const u16 = le ? readU16LE : readU16BE;
  const u32 = le ? readU32LE : readU32BE;
  const ifd0 = u32(tiff, 4);
  if (ifd0 + 2 > tiff.length) return false;
  const entries = u16(tiff, ifd0);
  const nextOffset = ifd0 + 2 + entries * 12;
  if (nextOffset + 4 > tiff.length) return false;
  const ifd1 = u32(tiff, nextOffset);
  if (ifd1 === 0 || ifd1 + 2 > tiff.length) return false;
  const count = u16(tiff, ifd1);
  for (let i = 0; i < count; i++) {
    const at = ifd1 + 2 + i * 12;
    if (at + 12 > tiff.length) break;
    const tag = u16(tiff, at);
    if (tag === 0x0201 || tag === 0x0111) return true;
  }
  return false;
}

/** Pixel size from the container header, for the formats where that is a fixed offset. */
export function sniffDimensions(
  bytes: Uint8Array,
  mime: MimeType
): { width: number; height: number } | undefined {
  try {
    switch (mime) {
      case 'image/png':
        return { width: readU32BE(bytes, 16), height: readU32BE(bytes, 20) };
      case 'image/gif':
        return { width: readU16LE(bytes, 6), height: readU16LE(bytes, 8) };
      case 'image/bmp':
        return { width: readU32LE(bytes, 18), height: Math.abs(readU32LE(bytes, 22) | 0) };
      case 'image/webp': {
        const chunk = String.fromCharCode(...bytes.subarray(12, 16));
        if (chunk === 'VP8X') {
          const w = 1 + (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16));
          const h = 1 + (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16));
          return { width: w, height: h };
        }
        if (chunk === 'VP8 ')
          return { width: readU16LE(bytes, 26) & 0x3fff, height: readU16LE(bytes, 28) & 0x3fff };
        if (chunk === 'VP8L') {
          const b = readU32LE(bytes, 21);
          return { width: 1 + (b & 0x3fff), height: 1 + ((b >>> 14) & 0x3fff) };
        }
        return undefined;
      }
      case 'image/jpeg': {
        let at = 2;
        while (at + 9 < bytes.length && bytes[at] === 0xff) {
          const marker = bytes[at + 1]!;
          const length = readU16BE(bytes, at + 2);
          if (
            marker >= 0xc0 &&
            marker <= 0xcf &&
            marker !== 0xc4 &&
            marker !== 0xc8 &&
            marker !== 0xcc
          ) {
            return { width: readU16BE(bytes, at + 7), height: readU16BE(bytes, at + 5) };
          }
          if (marker === 0xda) break;
          at += 2 + length;
        }
        return undefined;
      }
      default:
        return undefined;
    }
  } catch {
    return undefined;
  }
}

export function probeImageBytes(bytes: Uint8Array, mime: MimeType): ImageFacts {
  const metadata = readImageMetadata(bytes, mime);
  const parsed = metadata.exif ? parseExif(metadata.exif) : null;
  const facts: ImageFacts = {
    kind: 'image',
    alpha: sniffAlpha(bytes, mime),
    animated: metadata.animated,
    exif: metadata.exif !== null,
    gps: metadata.hasGps,
    icc: metadata.icc !== null,
    thumbnail: metadata.exif !== null && exifHasThumbnail(metadata.exif),
    orientation: metadata.orientation,
  };
  const dimensions = sniffDimensions(bytes, mime);
  if (dimensions && dimensions.width > 0 && dimensions.height > 0) facts.dimensions = dimensions;
  if (mime === 'image/gif') {
    const gif = walkGif(bytes);
    if (gif) {
      facts.frames = gif.frameCount;
      facts.animationSeconds = animationSeconds(gif.delaysMs);
      facts.loops = gif.loopCount;
    }
  }
  if (parsed) {
    facts.exifSummary = summarizeExif(parsed);
    facts.gpsPosition = exifGpsPosition(parsed);
  }
  if (metadata.icc) {
    const info = describeIcc(metadata.icc);
    facts.iccInfo = {
      description: info.description,
      colorSpace: info.colorSpace,
      bytes: info.bytes,
    };
  }
  return facts;
}

const ARTWORK_PREVIEW_LIMIT = 3 * 1024 * 1024;

function toDataUrl(bytes: Uint8Array, mimeType: string): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

const TAG_LABELS: Array<[key: string, label: string]> = [
  ['title', 'Title'],
  ['artist', 'Artist'],
  ['album', 'Album'],
  ['albumArtist', 'Album artist'],
  ['genre', 'Genre'],
  ['date', 'Date'],
  ['trackNumber', 'Track'],
  ['discNumber', 'Disc'],
  ['comment', 'Comment'],
  ['description', 'Description'],
];

async function probeMedia(blob: Blob, mime: MimeType): Promise<MediaFacts> {
  const { inspectMedia, openInput } = await import('../handlers/video/shared/inspect');
  if (mime === 'audio/aiff') {
    // mediabunny does not read AIFF; the converter bridges it through WAV, and so does the probe.
    const { aiffToWav } = await import('../handlers/audio/shared/aiff');
    blob = new Blob([aiffToWav(new Uint8Array(await blob.arrayBuffer())).wav], {
      type: 'audio/wav',
    });
  }
  const input = await openInput(blob);
  const [info, tags, tracks] = await Promise.all([
    inspectMedia(input),
    input.getMetadataTags(),
    input.getTracks(),
  ]);
  const tagKeys = Object.entries(tags)
    .filter(
      ([key, value]) => key !== 'images' && key !== 'raw' && value !== undefined && value !== null
    )
    .map(([key]) => key);
  const tagValues = TAG_LABELS.flatMap(([key, label]) => {
    const value = (tags as Record<string, unknown>)[key];
    if (value === undefined || value === null || value === '') return [];
    const text =
      value instanceof Date
        ? value.toISOString().slice(0, 10)
        : key === 'trackNumber' && tags.tracksTotal
          ? `${String(value)} of ${tags.tracksTotal}`
          : String(value);
    return [{ label, value: text }];
  });
  const cover = tags.images?.[0];
  const artworkPreview =
    cover && cover.data.byteLength <= ARTWORK_PREVIEW_LIMIT
      ? {
          dataUrl: toDataUrl(cover.data, cover.mimeType ?? 'image/jpeg'),
          mimeType: cover.mimeType ?? 'image/jpeg',
          bytes: cover.data.byteLength,
        }
      : null;
  return {
    kind: 'media',
    duration: info.duration,
    video: info.video
      ? {
          codec: info.video.codec,
          width: info.video.width,
          height: info.video.height,
          rotation: info.video.rotation,
          canDecode: info.video.canDecode,
        }
      : null,
    audio: info.audio.map((track) => ({
      codec: track.codec,
      channels: track.channels,
      sampleRate: track.sampleRate,
      canDecode: track.canDecode,
    })),
    otherTracks: tracks.filter((track) => !track.isVideoTrack() && !track.isAudioTrack()).length,
    tags: tagKeys,
    artwork: tags.images?.length ?? 0,
    tagValues,
    artworkPreview,
  };
}

export async function probeFacts(input: ConvertInput): Promise<FileFacts> {
  const category = formatForMime(input.mime)?.category;
  try {
    if (category === 'image') {
      return probeImageBytes(new Uint8Array(await input.blob.arrayBuffer()), input.mime);
    }
    if (category === 'audio' || category === 'video')
      return await probeMedia(input.blob, input.mime);
    return { kind: 'none', reason: 'unsupported category' };
  } catch (error) {
    return { kind: 'none', reason: error instanceof Error ? error.message : String(error) };
  }
}
