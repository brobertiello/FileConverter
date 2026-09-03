import type { MediaCategory, MimeType } from './types';

export interface FormatInfo {
  mime: MimeType;
  /** Canonical extension first; alternates after. */
  extensions: readonly string[];
  label: string;
  category: MediaCategory;
  /** Royalty-free formats are the outputs the UI nudges toward (handoff §8). */
  royaltyFree: boolean;
}

const define = <T extends Record<string, FormatInfo>>(table: T) => table;

/** Every format the app knows how to name. Handlers decide which pairs are convertible. */
export const FORMATS = define({
  jpeg: {
    mime: 'image/jpeg',
    extensions: ['jpg', 'jpeg'],
    label: 'JPEG',
    category: 'image',
    royaltyFree: true,
  },
  png: {
    mime: 'image/png',
    extensions: ['png'],
    label: 'PNG',
    category: 'image',
    royaltyFree: true,
  },
  webp: {
    mime: 'image/webp',
    extensions: ['webp'],
    label: 'WebP',
    category: 'image',
    royaltyFree: true,
  },
  avif: {
    mime: 'image/avif',
    extensions: ['avif'],
    label: 'AVIF',
    category: 'image',
    royaltyFree: true,
  },
  gif: {
    mime: 'image/gif',
    extensions: ['gif'],
    label: 'GIF',
    category: 'image',
    royaltyFree: true,
  },
  bmp: {
    mime: 'image/bmp',
    extensions: ['bmp'],
    label: 'BMP',
    category: 'image',
    royaltyFree: true,
  },
  heic: {
    mime: 'image/heic',
    extensions: ['heic'],
    label: 'HEIC',
    category: 'image',
    royaltyFree: false,
  },
  heif: {
    mime: 'image/heif',
    extensions: ['heif'],
    label: 'HEIF',
    category: 'image',
    royaltyFree: false,
  },
  svg: {
    mime: 'image/svg+xml',
    extensions: ['svg'],
    label: 'SVG',
    category: 'image',
    royaltyFree: true,
  },
  ico: {
    mime: 'image/x-icon',
    extensions: ['ico'],
    label: 'ICO',
    category: 'image',
    royaltyFree: true,
  },
  tiff: {
    mime: 'image/tiff',
    extensions: ['tif', 'tiff'],
    label: 'TIFF',
    category: 'image',
    royaltyFree: true,
  },

  mp3: {
    mime: 'audio/mpeg',
    extensions: ['mp3'],
    label: 'MP3',
    category: 'audio',
    royaltyFree: true,
  },
  wav: {
    mime: 'audio/wav',
    extensions: ['wav'],
    label: 'WAV',
    category: 'audio',
    royaltyFree: true,
  },
  flac: {
    mime: 'audio/flac',
    extensions: ['flac'],
    label: 'FLAC',
    category: 'audio',
    royaltyFree: true,
  },
  m4a: {
    mime: 'audio/mp4',
    extensions: ['m4a'],
    label: 'M4A (AAC)',
    category: 'audio',
    royaltyFree: false,
  },
  aac: {
    mime: 'audio/aac',
    extensions: ['aac'],
    label: 'AAC',
    category: 'audio',
    royaltyFree: false,
  },
  ogg: {
    mime: 'audio/ogg',
    extensions: ['ogg', 'oga'],
    label: 'OGG (Vorbis)',
    category: 'audio',
    royaltyFree: true,
  },
  opus: {
    mime: 'audio/opus',
    extensions: ['opus'],
    label: 'Opus',
    category: 'audio',
    royaltyFree: true,
  },
  aiff: {
    mime: 'audio/aiff',
    extensions: ['aiff', 'aif'],
    label: 'AIFF',
    category: 'audio',
    royaltyFree: true,
  },

  mp4: {
    mime: 'video/mp4',
    extensions: ['mp4', 'm4v'],
    label: 'MP4',
    category: 'video',
    royaltyFree: false,
  },
  mov: {
    mime: 'video/quicktime',
    extensions: ['mov'],
    label: 'MOV',
    category: 'video',
    royaltyFree: false,
  },
  webm: {
    mime: 'video/webm',
    extensions: ['webm'],
    label: 'WebM',
    category: 'video',
    royaltyFree: true,
  },
  mkv: {
    mime: 'video/x-matroska',
    extensions: ['mkv'],
    label: 'MKV',
    category: 'video',
    royaltyFree: true,
  },
  avi: {
    mime: 'video/x-msvideo',
    extensions: ['avi'],
    label: 'AVI',
    category: 'video',
    royaltyFree: true,
  },
  wmv: {
    mime: 'video/x-ms-asf',
    extensions: ['wmv', 'asf'],
    label: 'WMV',
    category: 'video',
    royaltyFree: false,
  },
  flv: {
    mime: 'video/x-flv',
    extensions: ['flv'],
    label: 'FLV',
    category: 'video',
    royaltyFree: false,
  },
  mpeg: {
    mime: 'video/mpeg',
    extensions: ['mpg', 'mpeg'],
    label: 'MPEG',
    category: 'video',
    royaltyFree: false,
  },
  threegp: {
    mime: 'video/3gpp',
    extensions: ['3gp'],
    label: '3GP',
    category: 'video',
    royaltyFree: false,
  },
  ogv: {
    mime: 'video/ogg',
    extensions: ['ogv'],
    label: 'OGV (Theora)',
    category: 'video',
    royaltyFree: true,
  },
  wma: {
    mime: 'audio/x-ms-wma',
    extensions: ['wma'],
    label: 'WMA',
    category: 'audio',
    royaltyFree: false,
  },

  zip: {
    mime: 'application/zip',
    extensions: ['zip'],
    label: 'ZIP',
    category: 'other',
    royaltyFree: true,
  },
  gzip: {
    mime: 'application/gzip',
    extensions: ['gz'],
    label: 'GZIP',
    category: 'other',
    royaltyFree: true,
  },
});

export type FormatKey = keyof typeof FORMATS;

const BY_MIME: ReadonlyMap<MimeType, FormatInfo> = new Map(
  Object.values(FORMATS).map((f) => [f.mime, f])
);

const BY_EXTENSION: ReadonlyMap<string, FormatInfo> = new Map(
  Object.values(FORMATS).flatMap((f) => f.extensions.map((ext) => [ext, f] as const))
);

/**
 * Detection libraries and browsers disagree on spelling. Everything funnels through this map so
 * the rest of the app only ever sees the canonical MIME from `FORMATS`.
 */
const MIME_ALIASES: Readonly<Record<string, MimeType>> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/vnd.microsoft.icon': 'image/x-icon',
  'audio/mp3': 'audio/mpeg',
  'audio/x-mpeg': 'audio/mpeg',
  'audio/vnd.wave': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/x-wav': 'audio/wav',
  'audio/x-flac': 'audio/flac',
  'audio/x-m4a': 'audio/mp4',
  'audio/x-aiff': 'audio/aiff',
  'audio/x-aac': 'audio/aac',
  'audio/vorbis': 'audio/ogg',
  'application/ogg': 'audio/ogg',
  'video/matroska': 'video/x-matroska',
  'video/vnd.avi': 'video/x-msvideo',
  'video/avi': 'video/x-msvideo',
  'video/msvideo': 'video/x-msvideo',
  'video/x-m4v': 'video/mp4',
  'video/x-ms-wmv': 'video/x-ms-asf',
  'application/vnd.ms-asf': 'video/x-ms-asf',
  'video/3gpp2': 'video/3gpp',
  'audio/x-ms-asf': 'audio/x-ms-wma',
  'application/x-gzip': 'application/gzip',
  'application/x-zip-compressed': 'application/zip',
};

export function normalizeMime(mime: string): MimeType | null {
  const lower = mime.toLowerCase().split(';')[0]?.trim() ?? '';
  const canonical = MIME_ALIASES[lower] ?? (lower as MimeType);
  return BY_MIME.has(canonical) ? canonical : null;
}

export function formatForMime(mime: MimeType): FormatInfo | undefined {
  return BY_MIME.get(mime);
}

export function formatForExtension(ext: string): FormatInfo | undefined {
  return BY_EXTENSION.get(ext.toLowerCase().replace(/^\./, ''));
}

export function extensionOf(fileName: string): string | null {
  const match = /\.([a-z0-9]+)$/i.exec(fileName);
  return match?.[1]?.toLowerCase() ?? null;
}

/** Swap the extension on a file name for the canonical one of the target format. */
export function renameForMime(fileName: string, mime: MimeType): string {
  const info = formatForMime(mime);
  const base = fileName.replace(/\.[a-z0-9]+$/i, '');
  return info ? `${base}.${info.extensions[0]}` : fileName;
}

export function labelForMime(mime: MimeType): string {
  return formatForMime(mime)?.label ?? mime;
}
