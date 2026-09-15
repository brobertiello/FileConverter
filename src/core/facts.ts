import { playCount } from '../handlers/image/shared/gif-walk';
import { labelForMime } from './formats';
import { formatClock } from './time';
import type { ConvertOptions, MimeType } from './types';

/**
 * What a file contains, and what a conversion would do with each part of it.
 *
 * `FileFacts` is produced by the worker-side probe (`src/core/probe.ts`) when a file is added.
 * `describeProperties` is a pure function from those facts, a target and the options to rows the
 * options drawer renders: an icon per property, its presence in the source, its fate in the
 * result, and the switch that decides that fate where there is a choice. Keeping this pure
 * means the drawer can never promise something the pipeline does not do: the capability tables
 * below mirror the handlers, and a unit test pins them to the handler constants.
 */

export type Presence = 'present' | 'absent' | 'unknown';

export interface ImageFacts {
  kind: 'image';
  alpha: Presence;
  animated: boolean;
  exif: boolean;
  gps: boolean;
  icc: boolean;
  thumbnail: boolean;
  /** EXIF orientation 1–8; 1 means upright or no tag. */
  orientation: number;
  /** Animated images: frame count, seconds per play, and the loop count (0 = forever, null = once). */
  frames?: number;
  animationSeconds?: number;
  loops?: number | null;
  /** Extras for the "eye": what the metadata actually says. */
  dimensions?: { width: number; height: number };
  exifSummary?: SummaryItem[];
  gpsPosition?: { latitude?: number; longitude?: number; altitude?: number } | null;
  iccInfo?: { description: string | null; colorSpace: string; bytes: number };
}

export interface SummaryItem {
  label: string;
  value: string;
}

export interface MediaFacts {
  kind: 'media';
  /** Seconds. */
  duration: number;
  video: {
    codec: string | null;
    width: number;
    height: number;
    rotation: number;
    /** Whether this browser can decode the track; unset when the probe did not ask. */
    canDecode?: boolean;
  } | null;
  audio: Array<{ codec: string | null; channels: number; sampleRate: number; canDecode?: boolean }>;
  /** Subtitle and other tracks the app does not carry. */
  otherTracks: number;
  /** Textual tag keys present (title, artist, …). */
  tags: string[];
  /** Embedded pictures (album art, cover). */
  artwork: number;
  /** Extras for the "eye". */
  tagValues?: SummaryItem[];
  artworkPreview?: { dataUrl: string; mimeType: string; bytes: number } | null;
}

export type RowDetails =
  { kind: 'list'; items: SummaryItem[] } | { kind: 'image'; dataUrl: string; caption: string };

export interface NoFacts {
  kind: 'none';
  /** Why the file could not be inspected, when known. */
  reason?: string;
}

export type FileFacts = ImageFacts | MediaFacts | NoFacts;

export type AfterState = 'kept' | 'removed' | 'changed' | 'absent' | 'unknown';
export type ToggleKey = 'metadata' | 'keepGps' | 'keepIcc' | 'keepArtwork';
export type PropertyIcon =
  | 'alpha'
  | 'animation'
  | 'camera'
  | 'location'
  | 'palette'
  | 'rotate'
  | 'thumbnail'
  | 'tag'
  | 'artwork'
  | 'video'
  | 'audio'
  | 'subtitles';

export interface PropertyRow {
  id: string;
  label: string;
  icon: PropertyIcon;
  before: { state: Presence; detail?: string };
  after: { state: AfterState; detail?: string };
  /** Present when the user can decide the fate of this property. */
  toggle?: { key: ToggleKey; on: boolean; disabled?: boolean; reason?: string };
  /** What the "eye" reveals: the metadata itself, read-only. */
  details?: RowDetails;
}

export type Engine = 'remux' | 'native' | 'wasm' | 'ffmpeg';

export interface DescribeContext {
  target: MimeType;
  options: ConvertOptions;
  /** The global privacy switch: forces every metadata toggle off. */
  stripAll: boolean;
  /** Strategy of the handler the planner would try first, when known. */
  engine?: Engine | undefined;
  /** Whether the job carries a companion picture (audio → video). */
  hasAttachment?: boolean | undefined;
  /** For an image sequence: how many images it holds. */
  parts?: number | undefined;
}

export const SEQUENCE_ROW_DEFAULTS = { fps: 12, secondsPerImage: 3 };

/** How each image target stores transparency. Mirrors the alpha policy in the image pipeline. */
export const IMAGE_ALPHA: Readonly<Record<string, 'full' | 'binary' | 'none'>> = {
  'image/png': 'full',
  'image/webp': 'full',
  'image/avif': 'full',
  'image/x-icon': 'full',
  'image/gif': 'binary',
  'image/jpeg': 'none',
  'image/bmp': 'none',
};

/** Image targets that can carry EXIF and an ICC profile (mirrors `METADATA_CAPABLE`). */
export const IMAGE_METADATA_TARGETS: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

/** Audio targets with a tag block the app writes (AAC streams and AIFF have none). */
export const AUDIO_TAG_TARGETS: ReadonlySet<string> = new Set([
  'audio/mpeg',
  'audio/wav',
  'audio/flac',
  'audio/mp4',
  'audio/opus',
  'audio/ogg',
]);

/** Video containers whose tags the app can carry. */
export const VIDEO_TAG_TARGETS: ReadonlySet<string> = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-matroska',
  'video/x-msvideo',
]);

const CODEC_LABELS: Readonly<Record<string, string>> = {
  avc: 'H.264',
  hevc: 'H.265',
  vp8: 'VP8',
  vp9: 'VP9',
  av1: 'AV1',
  aac: 'AAC',
  opus: 'Opus',
  mp3: 'MP3',
  vorbis: 'Vorbis',
  flac: 'FLAC',
  'pcm-s16': '16-bit PCM',
  'pcm-s24': '24-bit PCM',
  'pcm-f32': '32-bit float PCM',
  'pcm-s16be': '16-bit PCM',
  ulaw: 'µ-law',
  alaw: 'A-law',
};

export function codecLabel(codec: string | null): string {
  if (!codec) return 'unknown codec';
  return CODEC_LABELS[codec] ?? codec.toUpperCase();
}

const present = (detail?: string): PropertyRow['before'] =>
  detail ? { state: 'present', detail } : { state: 'present' };
const absent: PropertyRow['before'] = { state: 'absent' };
const after = (state: AfterState, detail?: string): PropertyRow['after'] =>
  detail ? { state, detail } : { state };

function formatPosition(p: { latitude?: number; longitude?: number; altitude?: number }): string {
  const parts: string[] = [];
  if (p.latitude !== undefined) {
    parts.push(`${Math.abs(p.latitude).toFixed(5)}° ${p.latitude >= 0 ? 'N' : 'S'}`);
  }
  if (p.longitude !== undefined) {
    parts.push(`${Math.abs(p.longitude).toFixed(5)}° ${p.longitude >= 0 ? 'E' : 'W'}`);
  }
  if (p.latitude === undefined || p.longitude === undefined) {
    parts.push(p.latitude === undefined ? 'latitude missing' : 'longitude missing');
  }
  if (p.altitude !== undefined) parts.push(`${Math.round(p.altitude)} m`);
  return parts.join(', ');
}

function withImageDetails(rows: PropertyRow[], facts: ImageFacts): PropertyRow[] {
  const detailsFor = (id: string): RowDetails | undefined => {
    switch (id) {
      case 'alpha':
        return facts.dimensions
          ? {
              kind: 'list',
              items: [
                {
                  label: 'Pixel size',
                  value: `${facts.dimensions.width}×${facts.dimensions.height}`,
                },
              ],
            }
          : undefined;
      case 'exif':
        return facts.exifSummary?.length ? { kind: 'list', items: facts.exifSummary } : undefined;
      case 'gps':
        return facts.gpsPosition
          ? {
              kind: 'list',
              items: [
                { label: 'Position', value: formatPosition(facts.gpsPosition) },
                {
                  label: 'Map',
                  value: 'not linked: opening a map would send the coordinates to a third party',
                },
              ],
            }
          : undefined;
      case 'icc':
        return facts.iccInfo
          ? {
              kind: 'list',
              items: [
                { label: 'Profile', value: facts.iccInfo.description ?? 'unnamed profile' },
                { label: 'Colour space', value: facts.iccInfo.colorSpace || 'unknown' },
                { label: 'Size', value: `${(facts.iccInfo.bytes / 1024).toFixed(1)} KB` },
              ],
            }
          : undefined;
      default:
        return undefined;
    }
  };
  return rows.map((row) => {
    const details = detailsFor(row.id);
    return details ? { ...row, details } : row;
  });
}

function withMediaDetails(rows: PropertyRow[], facts: MediaFacts): PropertyRow[] {
  const detailsFor = (id: string): RowDetails | undefined => {
    switch (id) {
      case 'tags':
        return facts.tagValues?.length ? { kind: 'list', items: facts.tagValues } : undefined;
      case 'artwork':
        return facts.artworkPreview
          ? {
              kind: 'image',
              dataUrl: facts.artworkPreview.dataUrl,
              caption: `${facts.artworkPreview.mimeType}, ${(facts.artworkPreview.bytes / 1024).toFixed(0)} KB`,
            }
          : undefined;
      case 'video':
        return facts.video
          ? {
              kind: 'list',
              items: [
                { label: 'Codec', value: codecLabel(facts.video.codec) },
                { label: 'Frame size', value: `${facts.video.width}×${facts.video.height}` },
                { label: 'Rotation', value: `${facts.video.rotation}°` },
                { label: 'Duration', value: `${facts.duration.toFixed(1)} s` },
              ],
            }
          : undefined;
      case 'audio':
        return facts.audio.length
          ? {
              kind: 'list',
              items: facts.audio.map((track, index) => ({
                label: facts.audio.length > 1 ? `Track ${index + 1}` : 'Track',
                value: `${codecLabel(track.codec)}, ${track.channels} ch, ${track.sampleRate} Hz`,
              })),
            }
          : undefined;
      default:
        return undefined;
    }
  };
  return rows.map((row) => {
    const details = detailsFor(row.id);
    return details ? { ...row, details } : row;
  });
}

function imageRows(facts: ImageFacts, ctx: DescribeContext): PropertyRow[] {
  const { target, options, stripAll } = ctx;
  const label = labelForMime(target);
  const metadataTarget = IMAGE_METADATA_TARGETS.has(target);
  const keep = options.metadata === 'keep' && !stripAll;
  const keepGps = keep && options.keepGps === true;
  const keepIcc = options.keepIcc !== false;
  const rows: PropertyRow[] = [];

  const alphaTarget = IMAGE_ALPHA[target] ?? 'full';
  const background = options.background ?? 'white';
  rows.push({
    id: 'alpha',
    label: 'Transparency',
    icon: 'alpha',
    before: { state: facts.alpha },
    after:
      facts.alpha === 'absent'
        ? after('absent')
        : alphaTarget === 'full'
          ? after(
              facts.alpha === 'unknown' ? 'unknown' : 'kept',
              facts.alpha === 'unknown' ? 'kept if present' : undefined
            )
          : alphaTarget === 'binary'
            ? after(
                'changed',
                `${label} keeps only fully transparent pixels; the rest is flattened onto ${background}`
              )
            : after('removed', `${label} has no transparency; flattened onto ${background}`),
  });

  if (facts.animated) {
    rows.push({
      id: 'animation',
      label: 'Animation',
      icon: 'animation',
      before: present(describeAnimation(facts)),
      after: after('changed', 'only the first frame is converted; pick a video target to keep it'),
    });
  }

  rows.push({
    id: 'exif',
    label: 'Camera and date (EXIF)',
    icon: 'camera',
    before: facts.exif ? present() : absent,
    after: !facts.exif
      ? after('absent')
      : !metadataTarget
        ? after('removed', `${label} cannot carry EXIF`)
        : keep
          ? after('kept', 'orientation tag reset, thumbnail dropped')
          : after('removed', stripAll ? 'privacy switch is on' : 'stripped by default'),
    toggle: {
      key: 'metadata',
      on: keep && metadataTarget && facts.exif,
      disabled: stripAll || !metadataTarget || !facts.exif,
      ...(stripAll
        ? { reason: 'Strip all metadata is on' }
        : !metadataTarget
          ? { reason: `${label} cannot carry EXIF` }
          : !facts.exif
            ? { reason: 'No EXIF in this file' }
            : {}),
    },
  });

  rows.push({
    id: 'gps',
    label: 'Location (GPS)',
    icon: 'location',
    before: facts.gps ? present() : absent,
    after: !facts.gps
      ? after('absent')
      : keepGps && metadataTarget
        ? after('kept', 'you chose to keep the location')
        : after('removed', keep ? 'removed unless you opt in' : 'stripped with the EXIF'),
    toggle: {
      key: 'keepGps',
      on: keepGps && metadataTarget && facts.gps,
      disabled: stripAll || !keep || !metadataTarget || !facts.gps,
      ...(stripAll
        ? { reason: 'Strip all metadata is on' }
        : !facts.gps
          ? { reason: 'No location in this file' }
          : !metadataTarget
            ? { reason: `${label} cannot carry EXIF` }
            : !keep
              ? { reason: 'Keep the camera and date info first' }
              : {}),
    },
  });

  rows.push({
    id: 'icc',
    label: 'Colour profile (ICC)',
    icon: 'palette',
    before: facts.icc ? present() : absent,
    after: !facts.icc
      ? after('absent')
      : !metadataTarget
        ? after('changed', `${label} cannot carry a profile; colours are converted to sRGB`)
        : keepIcc
          ? after('kept', 'embedded while the pixels still match it')
          : after('changed', 'dropped; colours are converted to sRGB'),
    toggle: {
      key: 'keepIcc',
      on: keepIcc && metadataTarget && facts.icc,
      disabled: !metadataTarget || !facts.icc,
      ...(!facts.icc
        ? { reason: 'No colour profile in this file' }
        : !metadataTarget
          ? { reason: `${label} cannot carry a profile` }
          : {}),
    },
  });

  if (facts.orientation > 1) {
    rows.push({
      id: 'orientation',
      label: 'Orientation',
      icon: 'rotate',
      before: present(`rotated by the EXIF tag (${facts.orientation})`),
      after: after('changed', 'baked into the pixels; upright everywhere'),
    });
  }

  if (facts.thumbnail) {
    rows.push({
      id: 'thumbnail',
      label: 'Embedded thumbnail',
      icon: 'thumbnail',
      before: present('often an uncropped copy of the original'),
      after: after('removed', 'always removed'),
    });
  }

  return withImageDetails(rows, facts);
}

function mediaRows(facts: MediaFacts, ctx: DescribeContext): PropertyRow[] {
  const { target, options, stripAll, engine } = ctx;
  const label = labelForMime(target);
  const rows: PropertyRow[] = [];
  const toGif = target === 'image/gif';
  const toAudio = target.startsWith('audio/');
  const toVideo = target.startsWith('video/');
  const toImage = target.startsWith('image/') && !toGif;
  const hasTags = facts.tags.length > 0;
  const hasArt = facts.artwork > 0;

  if (!facts.video && toVideo) {
    // Audio becoming a video: what fills the picture.
    const source =
      options.stillSource ?? (ctx.hasAttachment ? 'image' : hasArt ? 'artwork' : 'color');
    const fit =
      options.stillFit === 'cover'
        ? 'filling the frame'
        : options.stillFit === 'blur'
          ? 'over a blurred copy of itself'
          : 'fitted inside the frame';
    rows.push({
      id: 'picture',
      label: 'Picture',
      icon: 'thumbnail',
      before: hasArt ? present('cover art in the file') : absent,
      after: after(
        'changed',
        source === 'image'
          ? ctx.hasAttachment
            ? `your picture, ${fit}`
            : 'no picture attached yet; a solid colour'
          : source === 'artwork'
            ? hasArt
              ? `the cover art, ${fit}`
              : 'no cover art in this file; a solid colour'
            : `a solid colour${options.titleOverlay ? ' with the title' : ''}`
      ),
    });
  }

  if (facts.video) {
    const size = `${codecLabel(facts.video.codec)}, ${facts.video.width}×${facts.video.height}`;
    rows.push({
      id: 'video',
      label: 'Video',
      icon: 'video',
      before: present(size),
      after: toGif
        ? after('changed', `frames become a GIF at ${options.gifFps ?? 12} fps`)
        : toImage
          ? after(
              'changed',
              options.frameMode === 'sheet'
                ? `${options.sheet?.count ?? 12} frames tiled into a contact sheet`
                : `one frame at ${formatClock(options.frameTime ?? 0)}`
            )
          : toAudio
            ? after('removed', 'only the audio is kept')
            : options.videoCodec ||
                options.quality !== undefined ||
                options.resize ||
                options.frameRate
              ? after('changed', 're-encoded with your settings')
              : after(
                  'kept',
                  engine === 'ffmpeg'
                    ? 're-encoded by the fallback converter'
                    : `copied when ${label} can hold it, re-encoded otherwise`
                ),
    });
    if (facts.video.rotation && toVideo) {
      rows.push({
        id: 'rotation',
        label: 'Rotation',
        icon: 'rotate',
        before: present(`${facts.video.rotation}° flag`),
        after: after('kept', 'the picture stays upright'),
      });
    }
  }

  if (facts.audio.length > 0) {
    const first = facts.audio[0]!;
    const detail = `${codecLabel(first.codec)}, ${first.channels === 1 ? 'mono' : first.channels === 2 ? 'stereo' : `${first.channels} channels`}, ${(first.sampleRate / 1000).toFixed(1).replace(/\.0$/, '')} kHz${facts.audio.length > 1 ? `, ${facts.audio.length} tracks` : ''}`;
    rows.push({
      id: 'audio',
      label: 'Audio',
      icon: 'audio',
      before: present(detail),
      after: toGif
        ? after('removed', 'GIF has no sound')
        : toImage
          ? facts.video
            ? after('removed', 'a picture has no sound')
            : after(
                'changed',
                options.audioImage === 'spectrogram'
                  ? 'drawn as a spectrogram'
                  : 'drawn as a waveform'
              )
          : options.bitrateKbps || options.sampleRate || options.channels || options.pcmFormat
            ? after('changed', 're-encoded with your settings')
            : facts.audio.length > 1 && (engine === 'ffmpeg' || toAudio)
              ? after('changed', 'first track only')
              : after('kept', `copied when ${label} can hold it, re-encoded otherwise`),
    });
  } else if (toAudio) {
    rows.push({
      id: 'audio',
      label: 'Audio',
      icon: 'audio',
      before: absent,
      after: after('absent', 'this file has no audio track'),
    });
  }

  if (facts.otherTracks > 0) {
    rows.push({
      id: 'subtitles',
      label: 'Subtitles and other tracks',
      icon: 'subtitles',
      before: present(`${facts.otherTracks}`),
      after: after('removed', 'not carried over'),
    });
  }

  const tagTarget = toAudio
    ? AUDIO_TAG_TARGETS.has(target)
    : toVideo && VIDEO_TAG_TARGETS.has(target);
  const keepTags = toAudio
    ? options.metadata !== 'strip' && !stripAll
    : options.metadata === 'keep' && !stripAll;
  rows.push({
    id: 'tags',
    label: toAudio ? 'Tags (title, artist, album…)' : 'Container tags',
    icon: 'tag',
    before: hasTags ? present(facts.tags.slice(0, 4).join(', ')) : absent,
    after: !hasTags
      ? after('absent')
      : toGif || toImage
        ? after('removed', `${label} has no tags`)
        : !tagTarget
          ? after('removed', `${label} has no tag block`)
          : keepTags
            ? after('kept')
            : after('removed', stripAll ? 'privacy switch is on' : 'stripped'),
    toggle: {
      key: 'metadata',
      on: keepTags && tagTarget && hasTags && !toGif && !toImage,
      disabled: stripAll || !tagTarget || !hasTags || toGif || toImage,
      ...(stripAll
        ? { reason: 'Strip all metadata is on' }
        : !hasTags
          ? { reason: 'No tags in this file' }
          : toGif || toImage || !tagTarget
            ? { reason: `${label} has no tag block` }
            : {}),
    },
  });

  if (hasArt || toAudio) {
    // Audio → video writes the cover into MP4 and MOV tags when tags are kept.
    const stillVideo = toVideo && !facts.video;
    const artTarget = toAudio
      ? AUDIO_TAG_TARGETS.has(target)
      : stillVideo && (target === 'video/mp4' || target === 'video/quicktime');
    const keepArt = keepTags && options.keepArtwork !== false;
    rows.push({
      id: 'artwork',
      label: 'Album art',
      icon: 'artwork',
      before: hasArt
        ? present(facts.artwork === 1 ? '1 picture' : `${facts.artwork} pictures`)
        : absent,
      after: !hasArt
        ? after('absent')
        : !artTarget
          ? after(
              'removed',
              toAudio
                ? `${label} cannot carry artwork`
                : toVideo
                  ? stillVideo
                    ? `${label} has no place for cover art; it can still be the picture`
                    : 'not carried into video containers'
                  : 'a picture cannot carry album art'
            )
          : engine === 'ffmpeg'
            ? after('removed', 'the fallback converter does not carry artwork')
            : keepArt
              ? after('kept')
              : after('removed', keepTags ? 'you chose to drop it' : 'stripped with the tags'),
      toggle: {
        key: 'keepArtwork',
        on: keepArt && artTarget && hasArt && engine !== 'ffmpeg',
        disabled: stripAll || !keepTags || !artTarget || !hasArt || engine === 'ffmpeg',
        ...(stripAll
          ? { reason: 'Strip all metadata is on' }
          : !hasArt
            ? { reason: 'No artwork in this file' }
            : !artTarget
              ? { reason: `${label} cannot carry artwork` }
              : engine === 'ffmpeg'
                ? { reason: 'Not carried by the fallback converter' }
                : !keepTags
                  ? { reason: 'Keep the tags first' }
                  : {}),
      },
    });
  }

  return withMediaDetails(rows, facts);
}

/** What an animated image's timing reads like: "12 frames, 1.2 s, loops forever". */
export function describeAnimation(facts: ImageFacts): string {
  const parts: string[] = [];
  if (facts.frames !== undefined)
    parts.push(`${facts.frames} ${facts.frames === 1 ? 'frame' : 'frames'}`);
  if (facts.animationSeconds !== undefined) parts.push(`${facts.animationSeconds.toFixed(1)} s`);
  if (facts.loops === 0) parts.push('loops forever');
  else if (facts.loops !== undefined && facts.loops !== null)
    parts.push(`plays ${facts.loops + 1} times`);
  else if (facts.frames !== undefined) parts.push('plays once');
  return parts.join(', ') || 'animated';
}

/** An animated image becoming a video: frames stay, timing is decided, everything else goes. */
function imageToVideoRows(facts: ImageFacts, ctx: DescribeContext): PropertyRow[] {
  const { target, options } = ctx;
  const label = labelForMime(target);
  const rows: PropertyRow[] = [];
  const onePlay = facts.animationSeconds ?? 0;
  const plays = playCount(onePlay, options);
  const total = onePlay * plays;
  rows.push({
    id: 'animation',
    label: 'Animation',
    icon: 'animation',
    before: facts.animated ? present(describeAnimation(facts)) : present('a single frame'),
    after: after(
      'changed',
      facts.animated
        ? `${plays === 1 ? 'plays once' : `plays ${plays} times`}${total > 0 ? `, ${total.toFixed(1)} s of video` : ''}`
        : 'a still video'
    ),
  });
  const background = options.background ?? 'white';
  rows.push({
    id: 'alpha',
    label: 'Transparency',
    icon: 'alpha',
    before: { state: facts.alpha },
    after:
      facts.alpha === 'absent'
        ? after('absent')
        : after('removed', `${label} has no transparency; flattened onto ${background}`),
  });
  rows.push({
    id: 'exif',
    label: 'Camera and date (EXIF)',
    icon: 'camera',
    before: facts.exif ? present() : absent,
    after: facts.exif ? after('removed', `${label} cannot carry EXIF`) : after('absent'),
    toggle: {
      key: 'metadata',
      on: false,
      disabled: true,
      reason: facts.exif ? `${label} cannot carry EXIF` : 'No EXIF in this file',
    },
  });
  if (facts.gps) {
    rows.push({
      id: 'gps',
      label: 'Location (GPS)',
      icon: 'location',
      before: present(),
      after: after('removed', 'stripped with the EXIF'),
    });
  }
  if (facts.icc) {
    rows.push({
      id: 'icc',
      label: 'Colour profile (ICC)',
      icon: 'palette',
      before: present(),
      after: after('changed', 'colours are converted to sRGB for video'),
    });
  }
  return withImageDetails(rows, facts);
}

/** Several images becoming one video or GIF. `facts` describe the first image. */
function sequenceRows(facts: ImageFacts, ctx: DescribeContext, count: number): PropertyRow[] {
  const { target, options } = ctx;
  const label = labelForMime(target);
  const toGif = target === 'image/gif';
  const seq = options.sequence ?? {};
  const mode = seq.mode ?? 'timelapse';
  const seconds =
    mode === 'timelapse'
      ? count / (seq.fps ?? SEQUENCE_ROW_DEFAULTS.fps)
      : count * (seq.secondsPerImage ?? SEQUENCE_ROW_DEFAULTS.secondsPerImage);
  const rows: PropertyRow[] = [];
  rows.push({
    id: 'sequence',
    label: 'Images',
    icon: 'animation',
    before: present(
      `${count} images, in ${seq.order === 'captured' ? 'capture' : seq.order === 'added' ? 'added' : 'name'} order`
    ),
    after: after(
      'changed',
      `${count} ${mode === 'timelapse' ? `frames at ${seq.fps ?? SEQUENCE_ROW_DEFAULTS.fps} fps` : `slides of ${seq.secondsPerImage ?? SEQUENCE_ROW_DEFAULTS.secondsPerImage} s`}, ${seconds.toFixed(1)} s of ${toGif ? 'GIF' : 'video'}`
    ),
  });
  const background = options.background ?? '#0f172a';
  rows.push({
    id: 'alpha',
    label: 'Transparency',
    icon: 'alpha',
    before: { state: facts.alpha },
    after:
      facts.alpha === 'absent'
        ? after('absent', 'letterbox bars use the background colour')
        : toGif
          ? after(
              'changed',
              `flattened onto ${background}; GIF keeps only fully transparent pixels`
            )
          : after('removed', `${label} has no transparency; flattened onto ${background}`),
  });
  rows.push({
    id: 'exif',
    label: 'Camera and date (EXIF)',
    icon: 'camera',
    before: facts.exif ? present('read for the capture-time order') : absent,
    after: facts.exif ? after('removed', `${label} cannot carry EXIF`) : after('absent'),
  });
  if (facts.icc) {
    rows.push({
      id: 'icc',
      label: 'Colour profile (ICC)',
      icon: 'palette',
      before: present(),
      after: after('changed', 'colours are converted to sRGB'),
    });
  }
  return withImageDetails(rows, facts);
}

/**
 * When the probe could not read the file (legacy containers only ffmpeg opens, say), the
 * toggles still apply; the "before" column simply reads "unknown".
 */
function unknownRows(ctx: DescribeContext, category: 'image' | 'media'): PropertyRow[] {
  const rows =
    category === 'image'
      ? imageRows(
          {
            kind: 'image',
            alpha: 'unknown',
            animated: false,
            exif: true,
            gps: true,
            icc: true,
            thumbnail: false,
            orientation: 1,
          },
          ctx
        )
      : mediaRows(
          {
            kind: 'media',
            duration: 0,
            video: null,
            audio: [],
            otherTracks: 0,
            tags: ['unknown'],
            artwork: ctx.target.startsWith('audio/') ? 1 : 0,
          },
          ctx
        );
  return rows
    .filter((row) => row.toggle || row.id === 'alpha')
    .map((row) => ({ ...row, before: { state: 'unknown' } }));
}

/** Rows for the options drawer. Empty while the probe is still running (facts === null). */
export function describeProperties(facts: FileFacts | null, ctx: DescribeContext): PropertyRow[] {
  if (!facts) return [];
  const imageTarget = ctx.target.startsWith('image/') && ctx.target !== 'image/gif';
  if (facts.kind === 'none') {
    return unknownRows(ctx, imageTarget || ctx.target === 'image/gif' ? 'image' : 'media');
  }
  if (facts.kind === 'image') {
    if (ctx.parts !== undefined && ctx.parts > 1) return sequenceRows(facts, ctx, ctx.parts);
    if (ctx.target.startsWith('image/')) return imageRows(facts, ctx);
    if (ctx.target.startsWith('video/')) return imageToVideoRows(facts, ctx);
    return [];
  }
  return mediaRows(facts, ctx);
}

export type OptionsPatch = { [K in keyof ConvertOptions]?: ConvertOptions[K] | undefined };

/** The option patch that flipping a toggle produces. */
export function toggleToOptions(
  key: ToggleKey,
  on: boolean,
  category: 'image' | 'audio' | 'video'
): OptionsPatch {
  switch (key) {
    case 'metadata':
      // Audio keeps tags by default, so its "off" is an explicit strip; images and video strip by default.
      if (category === 'audio')
        return { metadata: on ? undefined : 'strip', keepArtwork: undefined };
      return { metadata: on ? 'keep' : undefined, keepGps: undefined };
    case 'keepGps':
      return { keepGps: on ? true : undefined };
    case 'keepIcc':
      return { keepIcc: on ? undefined : false };
    case 'keepArtwork':
      return { keepArtwork: on ? undefined : false };
  }
}
