import type { PropertyIcon } from '../core/facts';

export type GlyphName =
  | PropertyIcon
  | 'shield'
  | 'offline'
  | 'code'
  | 'fingerprint'
  | 'route'
  | 'cpu'
  | 'download'
  | 'eye'
  | 'memory'
  | 'gpu'
  | 'storage'
  | 'network'
  | 'bolt'
  | 'flask'
  | 'frames'
  | 'waveform'
  | 'image'
  | 'desktop'
  | 'phone'
  | 'clipboard';

/** Stroke icons for the properties panel, the explorer and the About page. 24-unit grid. */
const PATHS: Record<GlyphName, React.ReactNode> = {
  memory: (
    <>
      <rect x="3" y="7" width="18" height="10" rx="1.5" />
      <path d="M7 7v10M11 7v10M15 7v10M19 7v10M3 12h18" />
    </>
  ),
  gpu: (
    <>
      <rect x="3" y="6" width="18" height="11" rx="2" />
      <circle cx="12" cy="11.5" r="3" />
      <path d="M6 20h12M8 17v3M16 17v3" />
    </>
  ),
  storage: (
    <>
      <rect x="3" y="5" width="18" height="6" rx="1.5" />
      <rect x="3" y="13" width="18" height="6" rx="1.5" />
      <path d="M7 8h.01M7 16h.01" />
    </>
  ),
  network: (
    <>
      <path d="M2 9a14 14 0 0 1 20 0M5.5 12.5a9 9 0 0 1 13 0M9 16a4 4 0 0 1 6 0" />
      <circle cx="12" cy="19" r="1" />
    </>
  ),
  bolt: (
    <>
      <path d="M13 3 5 13h6l-1 8 8-10h-6l1-8Z" />
    </>
  ),
  flask: (
    <>
      <path d="M9 3h6M10 3v6l-5.5 9.5A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.5L14 9V3" />
      <path d="M7.5 15h9" />
    </>
  ),
  frames: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 9h18M3 15h18M9 5v14M15 5v14" />
    </>
  ),
  waveform: (
    <>
      <path d="M3 12h2l2-6 3 12 3-9 2 6 2-3h4" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="m21 16-5-5-8 8" />
    </>
  ),
  desktop: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </>
  ),
  phone: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <path d="M11 17h2" />
    </>
  ),
  clipboard: (
    <>
      <path d="M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1Z" />
      <path d="M8 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-1" />
      <path d="M9 12h6M9 16h4" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  offline: (
    <>
      <path d="M5 10a10 10 0 0 1 14 0M8.5 13.5a5 5 0 0 1 7 0" />
      <circle cx="12" cy="17.5" r="1" />
      <path d="m4 4 16 16" />
    </>
  ),
  code: (
    <>
      <path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14" />
    </>
  ),
  fingerprint: (
    <>
      <path d="M6 12a6 6 0 0 1 12 0v2M9 12a3 3 0 0 1 6 0v6M12 12v8M3.5 9A9 9 0 0 1 12 4a9 9 0 0 1 8.5 5" />
    </>
  ),
  route: (
    <>
      <circle cx="6" cy="18" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
      <path d="M8 17h4a4 4 0 0 0 4-4V9" />
    </>
  ),
  cpu: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <rect x="10" y="10" width="4" height="4" />
      <path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v11m0 0-4-4m4 4 4-4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </>
  ),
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

/**
 * One colour per meaning, the same everywhere a glyph appears: pictures are sky, sound and
 * experiments violet, moving pictures rose, trust and privacy emerald, the machine amber.
 * Property rows in the drawer colour their glyphs by state instead, on purpose.
 */
const GLYPH_TONE: Record<GlyphName, string> = {
  image: 'text-sky-300',
  thumbnail: 'text-sky-300',
  frames: 'text-sky-300',
  camera: 'text-sky-300',
  palette: 'text-sky-300',
  alpha: 'text-sky-300',
  animation: 'text-sky-300',
  rotate: 'text-sky-300',
  clipboard: 'text-sky-300',
  audio: 'text-violet-300',
  waveform: 'text-violet-300',
  artwork: 'text-violet-300',
  tag: 'text-violet-300',
  flask: 'text-violet-300',
  video: 'text-rose-300',
  subtitles: 'text-rose-300',
  shield: 'text-emerald-300',
  location: 'text-emerald-300',
  fingerprint: 'text-emerald-300',
  download: 'text-emerald-300',
  offline: 'text-emerald-300',
  cpu: 'text-amber-300',
  memory: 'text-amber-300',
  gpu: 'text-amber-300',
  storage: 'text-amber-300',
  network: 'text-amber-300',
  bolt: 'text-amber-300',
  code: 'text-amber-300',
  route: 'text-amber-300',
  desktop: 'text-amber-300',
  phone: 'text-amber-300',
  eye: 'text-slate-400',
};

export function PropertyGlyph({
  icon,
  className = 'size-5',
  toned = false,
}: {
  icon: GlyphName;
  className?: string;
  /** Colour the glyph by its meaning (see `GLYPH_TONE`) instead of inheriting the text colour. */
  toned?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={toned ? `${className} ${GLYPH_TONE[icon]}` : className}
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
