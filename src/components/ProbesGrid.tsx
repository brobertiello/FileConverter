import type { Capability } from '../core/capabilities';
import { PropertyGlyph, type GlyphName } from './icons';

const PLATFORM = new Set([
  'cross-origin-isolated',
  'offscreen-canvas',
  'opfs',
  'save-file-picker',
  'hardware-concurrency',
  'ffmpeg-core',
]);

const GROUPS: Array<{ title: string; icon: GlyphName; pick: (id: string) => boolean }> = [
  { title: 'Platform', icon: 'cpu', pick: (id) => PLATFORM.has(id) },
  {
    title: 'WebCodecs',
    icon: 'bolt',
    pick: (id) => id.startsWith('webcodecs-') || id === 'image-decoder',
  },
  { title: 'Video encode', icon: 'video', pick: (id) => id.startsWith('video-') },
  { title: 'Audio encode', icon: 'audio', pick: (id) => id.startsWith('audio-') },
  { title: 'Canvas encode', icon: 'thumbnail', pick: (id) => id.startsWith('canvas-') },
  { title: 'Image decode', icon: 'alpha', pick: (id) => id.startsWith('decode-') },
];

const SHORT: Record<string, string> = {
  'cross-origin-isolated': 'Cross-origin isolated',
  'offscreen-canvas': 'OffscreenCanvas',
  opfs: 'Private file system',
  'save-file-picker': 'Save-file picker',
  'hardware-concurrency': 'CPU cores',
  'ffmpeg-core': 'ffmpeg core',
  'webcodecs-video': 'VideoEncoder',
  'webcodecs-audio': 'AudioEncoder',
  'image-decoder': 'ImageDecoder',
};

/** "H.264 / AVC encode" → "H.264"; "canvas-image/png" → "PNG". */
function shortName(capability: Capability): string {
  const known = SHORT[capability.id];
  if (known) return known;
  const mime = /^(?:canvas|decode)-image\/(.+)$/.exec(capability.id)?.[1];
  if (mime) return mime.toUpperCase();
  return capability.label.split(' encode')[0]!.split(' / ')[0]!;
}

/** What to print next to the name, when the detail is worth a glance. */
function inlineDetail(capability: Capability): string | null {
  if (capability.id === 'hardware-concurrency') return capability.detail ?? null;
  if (capability.id === 'ffmpeg-core') {
    return capability.detail?.startsWith('multithreaded') ? 'multithreaded' : 'single-threaded';
  }
  return null;
}

type State = 'yes' | 'partial' | 'no';

function Mark({ state }: { state: State }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className="size-3 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {state === 'no' ? <path d="m4 4 8 8M12 4l-8 8" /> : <path d="m3 8.5 3 3 7-7" />}
    </svg>
  );
}

const CHIP: Record<State, string> = {
  yes: 'border-line bg-well text-slate-200 [&>svg]:text-emerald-300',
  partial: 'border-amber-400/40 bg-well text-amber-100 [&>svg]:text-amber-300',
  no: 'border-line bg-well text-slate-500 [&>svg]:text-rose-300',
};

/**
 * The capability probes as grouped chips: a tick or a cross per feature, an amber chip when the
 * main thread and a worker disagree, and the raw codec string as a tooltip.
 */
export function ProbesGrid({
  main,
  worker,
  userAgent,
}: {
  main: Capability[];
  worker: Capability[] | null;
  userAgent: string;
}) {
  const workerById = new Map((worker ?? []).map((c) => [c.id, c]));
  return (
    <div className="flex flex-col gap-2" data-testid="probes-grid">
      {GROUPS.map((group) => {
        const items = main.filter((c) => group.pick(c.id));
        if (items.length === 0) return null;
        return (
          <div
            key={group.title}
            className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-2"
          >
            {/* As tall as a chip, so the label centres on the first row of chips. */}
            <span className="section-label inline-flex h-[1.375rem] items-center gap-1.5 text-[0.62rem] leading-none">
              <PropertyGlyph icon={group.icon} className="size-3.5 shrink-0" toned />
              {group.title}
            </span>
            <div className="flex flex-wrap gap-1">
              {items.map((c) => {
                const inWorker = worker ? workerById.get(c.id)?.supported : undefined;
                const state: State =
                  c.supported && (inWorker ?? true)
                    ? 'yes'
                    : c.supported || inWorker
                      ? 'partial'
                      : 'no';
                const scope =
                  state === 'partial' ? (c.supported ? 'main thread only' : 'worker only') : null;
                const detail = inlineDetail(c);
                const tooltip = [c.label, c.detail ?? workerById.get(c.id)?.detail, scope]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <span
                    key={c.id}
                    data-testid="probe-chip"
                    data-id={c.id}
                    data-state={state}
                    title={tooltip}
                    className={`pill px-2 text-[0.68rem] ${CHIP[state]}`}
                  >
                    <Mark state={state} />
                    {shortName(c)}
                    {detail && <span className="font-medium text-slate-500">{detail}</span>}
                    {scope && (
                      <span className="text-[0.6rem] font-medium tracking-wide text-amber-300/80 uppercase">
                        {scope}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          </div>
        );
      })}
      <p
        className="truncate pt-1 font-mono text-[0.65rem] text-slate-600"
        title={userAgent}
        data-testid="user-agent"
      >
        {userAgent}
      </p>
    </div>
  );
}
