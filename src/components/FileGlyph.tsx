import { formatForMime } from '../core/formats';
import type { MimeType } from '../core/types';
import { PropertyGlyph } from './icons';

/** A file's kind at a glance: picture, sound, moving picture, or an unknown document. */
export function FileGlyph({
  mime,
  className = 'size-10 rounded-[10px]',
  glyphClassName = 'size-5',
}: {
  mime: MimeType | null | undefined;
  className?: string;
  glyphClassName?: string;
}) {
  const category = mime ? formatForMime(mime)?.category : undefined;
  return (
    <span
      className={`flex shrink-0 items-center justify-center bg-well text-slate-500 ${className}`}
      aria-hidden="true"
    >
      {category === 'image' && <PropertyGlyph icon="image" className={glyphClassName} toned />}
      {category === 'audio' && <PropertyGlyph icon="audio" className={glyphClassName} toned />}
      {category === 'video' && <PropertyGlyph icon="video" className={glyphClassName} toned />}
      {!category && (
        <svg
          viewBox="0 0 24 24"
          className={glyphClassName}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" />
          <path d="M14 3v5h5" />
        </svg>
      )}
    </span>
  );
}
