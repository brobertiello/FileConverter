import { labelForMime } from '../core/formats';
import { registry } from '../core/run';
import type { HandlerStrategy, MimeType } from '../core/types';

const ENGINE: Record<HandlerStrategy, { short: string; dot: string; text: string }> = {
  remux: { short: 'copy', dot: 'bg-emerald-400', text: 'text-emerald-300' },
  native: { short: 'native', dot: 'bg-sky-400', text: 'text-sky-300' },
  wasm: { short: 'wasm', dot: 'bg-violet-400', text: 'text-violet-300' },
  ffmpeg: { short: 'ffmpeg', dot: 'bg-amber-400', text: 'text-amber-300' },
};

const names = (mimes: readonly MimeType[]) =>
  mimes.map((mime) => labelForMime(mime).replace(/\s*\(.*\)$/, '')).join(' · ');

/** The handler registry as compact cards: engine, where it runs, what it reads and writes. */
export function ConvertersTable() {
  return (
    <ul className="flex flex-col gap-2" data-testid="converters-grid">
      {registry.all().map((m) => {
        const engine = ENGINE[m.strategy];
        return (
          <li key={m.id} className="card flex flex-col gap-1.5 px-3.5 py-2.5" data-id={m.id}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span aria-hidden="true" className={`size-1.5 rounded-full ${engine.dot}`} />
              <span className="text-sm font-medium text-white">{m.label}</span>
              <span className={`text-[0.65rem] font-semibold uppercase ${engine.text}`}>
                {engine.short}
              </span>
              <span className="pill border-slate-800 px-2 py-0 text-[0.65rem] text-slate-400">
                {m.runsOn === 'main' ? 'main thread' : 'worker'}
              </span>
              <span className="ml-auto font-mono text-[0.65rem] text-slate-600">{m.id}</span>
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              <span className="section-label mr-2">In</span>
              {names(m.inputs)}
            </p>
            <p className="text-xs leading-relaxed text-slate-400">
              <span className="section-label mr-2">Out</span>
              {names(m.outputs)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
