import { fileTypeFromBlob } from 'file-type';
import { extensionOf, formatForExtension, normalizeMime } from './formats';
import type { MimeType } from './types';

export type DetectionSource = 'magic' | 'sniff' | 'extension' | 'none';

export interface Detection {
  /** Canonical MIME the app will treat the file as, or null when nothing is recognized. */
  mime: MimeType | null;
  /** How `mime` was decided. `extension` is the untrusted fallback (handoff §3.4). */
  source: DetectionSource;
  /** What the file name claims, when its extension maps to a known format. */
  claimedMime: MimeType | null;
  /** True when the bytes and the extension disagree (a PNG named `.jpg`). */
  extensionMismatch: boolean;
  /** Raw detector output for the debug view (may be a type the app does not handle). */
  rawMime: string | null;
}

const SVG_SNIFF_BYTES = 2048;

/** SVG is XML text, which magic-byte libraries deliberately do not detect. */
async function looksLikeSvg(blob: Blob): Promise<boolean> {
  try {
    const head = (await blob.slice(0, SVG_SNIFF_BYTES).text()).replace(/^\uFEFF/, '');
    return /^\s*</.test(head) && /<svg[\s>]/i.test(head);
  } catch {
    return false;
  }
}

/**
 * Magic bytes first, SVG text sniff second, extension last. Never trusts the extension when
 * the bytes say something else, but always reports what the extension claimed so the UI can
 * tell the user "this .jpg is really a PNG".
 */
export async function detectType(blob: Blob, fileName: string): Promise<Detection> {
  const ext = extensionOf(fileName);
  const claimedMime = ext ? (formatForExtension(ext)?.mime ?? null) : null;

  let rawMime: string | null = null;
  let mime: MimeType | null = null;
  let source: DetectionSource = 'none';

  const magic = await fileTypeFromBlob(blob).catch(() => undefined);
  if (magic) {
    rawMime = magic.mime;
    mime = normalizeMime(magic.mime);
    if (mime) source = 'magic';
  }

  // file-type reports generic XML for `<?xml` prologues, so sniff whenever nothing usable matched.
  if (!mime && (await looksLikeSvg(blob))) {
    mime = 'image/svg+xml';
    source = 'sniff';
    rawMime = 'image/svg+xml (sniffed)';
  }

  if (!mime && !magic && claimedMime) {
    mime = claimedMime;
    source = 'extension';
  }

  const extensionMismatch =
    mime !== null && claimedMime !== null && source !== 'extension' && claimedMime !== mime;

  return { mime, source, claimedMime, extensionMismatch, rawMime };
}
