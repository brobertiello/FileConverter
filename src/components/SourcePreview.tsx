import { useState } from 'react';
import { formatForMime } from '../core/formats';
import type { Job } from '../store/jobs';
import { useBlobUrl } from './useResultUrl';

/**
 * The file itself at the top of the inspector: the picture (an SVG or an animated GIF as the
 * browser shows it, everything else through the preview made in a worker), the video behind
 * its poster frame with the browser's own controls, the audio with its cover art or waveform
 * and a player. Whatever the browser cannot play falls back to the still preview, and a file
 * with no preview yet shows nothing rather than an empty box.
 */
export function SourcePreview({ job }: { job: Job }) {
  const mime = job.detection?.mime ?? null;
  const category = mime ? formatForMime(mime)?.category : undefined;
  const animatedGif = mime === 'image/gif' && job.facts?.kind === 'image' && job.facts.animated;
  const showsFile =
    category === 'video' || category === 'audio' || mime === 'image/svg+xml' || animatedGif;
  const previewUrl = useBlobUrl(job.preview?.blob);
  const fileUrl = useBlobUrl(showsFile ? job.file : null);
  // The browser's own player, until it says it cannot play this container or codec.
  const [playable, setPlayable] = useState(true);

  if (category === 'image') {
    const src = mime === 'image/svg+xml' || animatedGif ? fileUrl : previewUrl;
    if (!src) return null;
    return (
      <figure
        className="overflow-hidden rounded-[10px] bg-well"
        data-testid="source-preview"
        data-kind="picture"
      >
        <img src={src} alt="" className="mx-auto max-h-52 w-auto max-w-full object-contain" />
      </figure>
    );
  }

  if (category === 'video') {
    if (playable && fileUrl) {
      return (
        <video
          src={fileUrl}
          controls
          preload="metadata"
          poster={previewUrl ?? undefined}
          onError={() => setPlayable(false)}
          className="aspect-video w-full rounded-[10px] bg-well"
          data-testid="source-preview"
          data-kind="video"
        />
      );
    }
    if (!previewUrl) return null;
    return (
      <figure
        className="overflow-hidden rounded-[10px] bg-well"
        data-testid="source-preview"
        data-kind="frame"
      >
        <img
          src={previewUrl}
          alt=""
          className="mx-auto max-h-52 w-auto max-w-full object-contain"
        />
      </figure>
    );
  }

  if (category === 'audio') {
    const player = playable && fileUrl;
    if (!previewUrl && !player) return null;
    return (
      <div className="flex flex-col gap-2" data-testid="source-preview" data-kind="audio">
        {previewUrl &&
          (job.preview?.kind === 'artwork' ? (
            <figure className="overflow-hidden rounded-[10px] bg-well">
              <img src={previewUrl} alt="" className="mx-auto max-h-52 w-auto object-contain" />
            </figure>
          ) : (
            <img
              src={previewUrl}
              alt=""
              className="h-16 w-full rounded-[10px] bg-well object-fill px-2"
              data-testid="source-waveform"
            />
          ))}
        {player && (
          <audio
            src={fileUrl}
            controls
            preload="metadata"
            onError={() => setPlayable(false)}
            className="h-10 w-full"
          />
        )}
      </div>
    );
  }

  return null;
}
