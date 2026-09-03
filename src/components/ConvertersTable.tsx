import { labelForMime } from '../core/formats';
import { registry } from '../core/run';
import type { HandlerManifest, HandlerStrategy, MimeType } from '../core/types';
import { PropertyGlyph, type GlyphName } from './icons';

const ENGINE: Record<HandlerStrategy, { short: string; long: string; dot: string; text: string }> =
  {
    remux: { short: 'copy', long: 'stream copy', dot: 'bg-emerald-400', text: 'text-emerald-300' },
    native: { short: 'native', long: 'browser codecs', dot: 'bg-sky-400', text: 'text-sky-300' },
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

const names = (mimes: readonly MimeType[]) =>
  mimes.map((mime) => labelForMime(mime).replace(/ ?[(][^)]*[)]$/, '')).join(' · ');

/**
 * The handler registry as three columns, one per media type, so the whole tab fits without
 * scrolling: each card is engine, name, and what it reads and writes. Handlers run in a worker
 * unless tagged "main thread", the exception worth pointing out.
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
              {handlers.map((m) => {
                const engine = ENGINE[m.strategy];
                return (
                  <li
                    key={m.id}
                    className="card flex flex-col gap-0.5 px-3 py-1.5"
                    data-id={m.id}
                    title={`${m.id} · ${engine.long} · ${m.runsOn === 'main' ? 'runs on the main thread' : 'runs in a worker'}`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className={`size-1.5 shrink-0 rounded-full ${engine.dot}`}
                      />
                      <span className="min-w-0 flex-1 text-sm leading-tight font-medium text-white">
                        {m.label}
                      </span>
                      <span
                        className={`ml-auto shrink-0 text-[0.6rem] font-semibold uppercase ${engine.text}`}
                      >
                        {engine.short}
                      </span>
                      {m.runsOn === 'main' && (
                        <span className="shrink-0 text-[0.6rem] tracking-wide text-slate-500 uppercase">
                          main thread
                        </span>
                      )}
                      {m.experimental && (
                        <span className="shrink-0 text-[0.6rem] tracking-wide text-violet-300 uppercase">
                          experimental
                        </span>
                      )}
                    </div>
                    <p
                      className="truncate text-[0.7rem] leading-tight text-slate-400"
                      title={names(m.inputs)}
                    >
                      <span className="mr-1 text-slate-600">in</span>
                      {names(m.inputs)}
                    </p>
                    <p
                      className="truncate text-[0.7rem] leading-tight text-slate-400"
                      title={names(m.outputs)}
                    >
                      <span className="mr-1 text-slate-600">out</span>
                      {names(m.outputs)}
                    </p>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
