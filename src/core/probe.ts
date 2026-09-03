import { readImageMetadata } from '../handlers/image/shared/metadata';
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

export function probeImageBytes(bytes: Uint8Array, mime: MimeType): ImageFacts {
  const metadata = readImageMetadata(bytes, mime);
  return {
    kind: 'image',
    alpha: sniffAlpha(bytes, mime),
    animated: metadata.animated,
    exif: metadata.exif !== null,
    gps: metadata.hasGps,
    icc: metadata.icc !== null,
    thumbnail: metadata.exif !== null && exifHasThumbnail(metadata.exif),
    orientation: metadata.orientation,
  };
}

async function probeMedia(blob: Blob): Promise<MediaFacts> {
  const { inspectMedia, openInput } = await import('../handlers/video/shared/inspect');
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
  return {
    kind: 'media',
    duration: info.duration,
    video: info.video
      ? {
          codec: info.video.codec,
          width: info.video.width,
          height: info.video.height,
          rotation: info.video.rotation,
        }
      : null,
    audio: info.audio.map((track) => ({
      codec: track.codec,
      channels: track.channels,
      sampleRate: track.sampleRate,
    })),
    otherTracks: tracks.filter((track) => !track.isVideoTrack() && !track.isAudioTrack()).length,
    tags: tagKeys,
    artwork: tags.images?.length ?? 0,
  };
}

export async function probeFacts(input: ConvertInput): Promise<FileFacts> {
  const category = formatForMime(input.mime)?.category;
  try {
    if (category === 'image') {
      return probeImageBytes(new Uint8Array(await input.blob.arrayBuffer()), input.mime);
    }
    if (category === 'audio' || category === 'video') return await probeMedia(input.blob);
    return { kind: 'none', reason: 'unsupported category' };
  } catch (error) {
    return { kind: 'none', reason: error instanceof Error ? error.message : String(error) };
  }
}
