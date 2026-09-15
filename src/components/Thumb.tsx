import { formatForMime } from '../core/formats';
import type { Job } from '../store/jobs';
import { FileGlyph } from './FileGlyph';
import { PropertyGlyph } from './icons';
import { useBlobUrl } from './useResultUrl';

/**
 * The file at a glance: its preview once there is one (the picture, a frame of the video, the
 * cover art or the waveform of a song), the category glyph until then or when there is none.
 * Video and audio previews carry a small badge so a poster frame is not taken for a photo.
 */
export function Thumb({
  job,
  className = 'size-10 rounded-[10px]',
  glyphClassName = 'size-5',
}: {
  job: Job;
  className?: string;
  glyphClassName?: string;
}) {
  const url = useBlobUrl(job.preview?.blob);
  const mime = job.detection?.mime;
  const category = mime ? formatForMime(mime)?.category : undefined;
  if (!url || !job.preview) {
    const pending = job.previewState === 'pending' && job.status === 'ready';
    return (
      <FileGlyph
        mime={mime}
        className={pending ? `${className} animate-pulse` : className}
        glyphClassName={glyphClassName}
      />
    );
  }
  const badge = category === 'video' ? 'video' : category === 'audio' ? 'audio' : null;
  return (
    <span
      className={`relative flex shrink-0 overflow-hidden bg-well ${className}`}
      aria-hidden="true"
      data-testid="thumb"
      data-kind={job.preview.kind}
    >
      <img src={url} alt="" className="size-full object-cover" draggable={false} decoding="async" />
      {badge && (
        <span className="absolute right-0.5 bottom-0.5 flex items-center justify-center rounded-full bg-slate-950/75 p-[3px]">
          <PropertyGlyph icon={badge} className="size-2.5" toned />
        </span>
      )}
    </span>
  );
}
