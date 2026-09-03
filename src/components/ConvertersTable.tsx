import { useId, useRef } from 'react';
import { labelForMime } from '../core/formats';
import { registry } from '../core/run';
import type { HandlerManifest, HandlerStrategy, MimeType } from '../core/types';
import { PropertyGlyph, type GlyphName } from './icons';
import { Popover } from './Popover';
import { usePopover } from './usePopover';

const ENGINE: Record<HandlerStrategy, { short: string; long: string; dot: string; text: string }> =
  {
    remux: { short: 'copy', long: 'Stream copy', dot: 'bg-emerald-400', text: 'text-emerald-300' },
    native: { short: 'native', long: 'Browser codecs', dot: 'bg-sky-400', text: 'text-sky-300' },
    wasm: {
      short: 'wasm',
      long: 'WebAssembly codec',
      dot: 'bg-violet-400',
      text: 'text-violet-300',
    },
    ffmpeg: {
      short: 'ffmpeg',
      long: 'ffmpeg fallback',
      dot: 'bg-amber-400',
      text: 'text-amber-300',
    },
  };

const COLUMNS: Array<{ category: HandlerManifest['category']; title: string; icon: GlyphName }> = [
  { category: 'image', title: 'Images', icon: 'thumbnail' },
  { category: 'audio', title: 'Audio', icon: 'audio' },
  { category: 'video', title: 'Video', icon: 'video' },
];

/** A glyph per converter: what it makes, not how. */
const ICONS: Record<string, GlyphName> = {
  'image-codecs': 'image',
  'canvas-image': 'image',
  'svg-raster': 'code',
  'image-sequence': 'frames',
  'mediabunny-remux': 'route',
  'mediabunny-transcode': 'video',
  'video-gif': 'animation',
  'video-frames': 'thumbnail',
  'animated-video': 'animation',
  'ffmpeg-wasm': 'bolt',
  'mediabunny-audio-remux': 'route',
  'mediabunny-audio': 'audio',
  'audio-video': 'artwork',
  'audio-image': 'waveform',
  'ffmpeg-wasm-audio': 'bolt',
};

const names = (mimes: readonly MimeType[]) =>
  mimes.map((mime) => labelForMime(mime).replace(/ ?[(][^)]*[)]$/, '')).join(' · ');

/**
 * One converter: glyph, name, engine, and how many formats it reads and writes. The formats
 * themselves live in a card that appears underneath on hover or focus, and in the
 * accessibility tree at all times.
 */
function ConverterCard({ manifest: m }: { manifest: HandlerManifest }) {
  const id = useId();
  const card = useRef<HTMLLIElement>(null);
  const popover = usePopover(320, 140, 'start');
  const engine = ENGINE[m.strategy];
  const show = () => {
    if (card.current) popover.show(card.current);
  };
  return (
    <li
      ref={card}
      tabIndex={0}
      data-id={m.id}
      aria-describedby={id}
      className="card flex items-center gap-2.5 px-3 py-2 outline-none transition hover:border-slate-600 focus-visible:ring-2 focus-visible:ring-sky-300"
      onMouseEnter={show}
      onMouseLeave={popover.hide}
      onFocus={show}
      onBlur={popover.hide}
    >
      <span
        className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-800/80 text-sky-300"
        aria-hidden="true"
      >
        <PropertyGlyph icon={ICONS[m.id] ?? 'route'} className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-sm leading-tight font-medium text-white">{m.label}</span>
          <span className={`ml-auto shrink-0 text-[0.6rem] font-semibold uppercase ${engine.text}`}>
            {engine.short}
          </span>
        </div>
        <p className="flex flex-wrap items-center gap-x-2 text-[0.7rem] leading-tight text-slate-500">
          <span>
            {m.inputs.length} in · {m.outputs.length} out
          </span>
          {m.runsOn === 'main' && <span className="tracking-wide uppercase">main thread</span>}
          {m.experimental && (
            <span className="tracking-wide text-violet-300 uppercase">experimental</span>
          )}
        </p>
      </div>
      <span id={id} className="sr-only">
        {engine.long}. Reads {names(m.inputs)}. Writes {names(m.outputs)}.
      </span>
      <Popover open={popover.open} placement={popover.placement} host={popover.host}>
        <p className="mb-1 flex items-center gap-1.5 text-[0.65rem] font-semibold tracking-[0.12em] text-slate-500 uppercase">
          <span aria-hidden="true" className={`size-1.5 rounded-full ${engine.dot}`} />
          {engine.long} · {m.runsOn === 'main' ? 'main thread' : 'in a worker'}
        </p>
        <p className="text-slate-300">
          <span className="mr-1 text-slate-500">In</span>
          {names(m.inputs)}
        </p>
        <p className="text-slate-300">
          <span className="mr-1 text-slate-500">Out</span>
          {names(m.outputs)}
        </p>
      </Popover>
    </li>
  );
}

/**
 * The handler registry as three columns, one per media type, so the whole tab fits without
 * scrolling. Hover or focus a card for the formats it reads and writes.
 */
export function ConvertersTable() {
  const all = registry.all();
  return (
    <div className="grid gap-3 sm:grid-cols-3" data-testid="converters-grid">
      {COLUMNS.map((column) => {
        const handlers = all.filter((m) => m.category === column.category);
        return (
          <section key={column.category} className="flex flex-col gap-2">
            <p className="section-label inline-flex items-center gap-1.5">
              <PropertyGlyph icon={column.icon} className="size-3.5 text-slate-500" />
              {column.title}
              <span className="font-normal text-slate-600">{handlers.length}</span>
            </p>
            <ul className="flex flex-col gap-1.5">
              {handlers.map((m) => (
                <ConverterCard key={m.id} manifest={m} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
