import type { PropertyIcon } from '../core/facts';

/** Stroke icons for the properties panel and the explorer. 24-unit grid, currentColor. */
const PATHS: Record<PropertyIcon, React.ReactNode> = {
  alpha: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M4 12h8V4M12 20v-8h8" />
    </>
  ),
  animation: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  location: (
    <>
      <path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11Z" />
      <circle cx="12" cy="10" r="2.2" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3a9 9 0 0 0 0 18c1.4 0 2-.9 2-1.8 0-.6-.4-1-.4-1.6 0-.9.7-1.6 1.6-1.6H17a4 4 0 0 0 4-4c0-5-4-9-9-9Z" />
      <circle cx="7.5" cy="12" r="1" />
      <circle cx="10" cy="8" r="1" />
      <circle cx="14.5" cy="7.5" r="1" />
    </>
  ),
  rotate: (
    <>
      <path d="M20 12a8 8 0 1 1-2.3-5.7" />
      <path d="M20 4v4h-4" />
    </>
  ),
  thumbnail: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <rect x="13" y="12" width="6" height="5" rx="1" />
      <path d="m3 16 5-4 4 3" />
    </>
  ),
  tag: (
    <>
      <path d="M4 4h7l9 9-7 7-9-9V4Z" />
      <circle cx="8.5" cy="8.5" r="1.2" />
    </>
  ),
  artwork: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 17V9l7-1.5V15" />
      <circle cx="7.5" cy="17" r="1.5" />
      <circle cx="14.5" cy="15" r="1.5" />
    </>
  ),
  video: (
    <>
      <rect x="3" y="6" width="13" height="12" rx="2" />
      <path d="m16 10 5-3v10l-5-3" />
    </>
  ),
  audio: (
    <>
      <path d="M4 12h2l2-5 3 10 3-8 2 5 2-2h2" />
    </>
  ),
  subtitles: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M7 12h4M13 12h4M7 15h7" />
    </>
  ),
};

export function PropertyGlyph({
  icon,
  className = 'size-5',
}: {
  icon: PropertyIcon;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[icon]}
    </svg>
  );
}
