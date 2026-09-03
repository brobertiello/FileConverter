import { useMemo, useState } from 'react';
import { FORMATS, labelForMime, type FormatInfo } from '../core/formats';
import { planCandidates, validTargets } from '../core/planner';
import { registry } from '../core/run';
import type { HandlerStrategy, MimeType } from '../core/types';

const ENGINE: Record<HandlerStrategy, { short: string; long: string; className: string }> = {
  remux: { short: 'copy', long: 'stream copy, no re-encode', className: 'text-emerald-300' },
  native: { short: 'native', long: "the browser's own codecs", className: 'text-sky-300' },
  wasm: { short: 'wasm', long: 'a small WebAssembly codec', className: 'text-violet-300' },
  ffmpeg: { short: 'ffmpeg', long: 'the ffmpeg.wasm fallback', className: 'text-amber-300' },
};

interface Chip {
  mime: MimeType;
  label: string;
  category: FormatInfo['category'];
  isInput: boolean;
}

/** Every format the app reads or writes, grouped, computed once from the registry. */
function buildChips(): Array<{
  category: 'image' | 'audio' | 'video';
  title: string;
  chips: Chip[];
}> {
  const outputs = new Set<MimeType>();
  const inputs = new Map<MimeType, MimeType[]>();
  for (const format of Object.values(FORMATS)) {
    const targets = validTargets(registry, format.mime);
    if (targets.length > 0) inputs.set(format.mime, targets);
    for (const target of targets) outputs.add(target);
  }
  return (['image', 'audio', 'video'] as const).map((category) => ({
    category,
    title: { image: 'Images', audio: 'Audio', video: 'Video' }[category],
    chips: Object.values(FORMATS)
      .filter((f) => f.category === category && (inputs.has(f.mime) || outputs.has(f.mime)))
      .map((f) => ({
        mime: f.mime,
        label: f.label,
        category: f.category,
        isInput: inputs.has(f.mime),
      })),
  }));
}

type ChipState = 'idle' | 'source' | 'target' | 'dimmed';

const CHIP_CLASS: Record<ChipState, string> = {
  idle: 'border-slate-700 bg-slate-900/60 text-slate-200 hover:border-slate-500 hover:text-white',
  source: 'border-sky-300 bg-sky-400/15 text-white ring-2 ring-sky-400/40',
  target: 'border-emerald-400/60 bg-emerald-400/10 text-emerald-100',
  dimmed: 'border-slate-800 bg-slate-950/40 text-slate-600',
};

/**
 * The interactive format map: pick a format and every format it can become lights up, with the
 * engine that would do it; everything else dims. Built from the same planner the app uses, so it
 * cannot drift from what the converter actually offers.
 */
export function FormatExplorer() {
  const groups = useMemo(() => buildChips(), []);
  const [source, setSource] = useState<MimeType | null>(null);

  const reach = useMemo(() => {
    if (!source) return null;
    const map = new Map<MimeType, HandlerStrategy | undefined>();
    for (const target of validTargets(registry, source)) {
      map.set(target, planCandidates(registry, { input: source, output: target })[0]?.strategy);
    }
    return map;
  }, [source]);

  const stateOf = (chip: Chip): ChipState => {
    if (!source) return 'idle';
    if (chip.mime === source) return 'source';
    return reach?.has(chip.mime) ? 'target' : 'dimmed';
  };

  const sourceChip = source
    ? groups.flatMap((g) => g.chips).find((chip) => chip.mime === source)
    : undefined;
  const enginesUsed = reach
    ? [...new Set([...reach.values()].filter((s): s is HandlerStrategy => s !== undefined))]
    : [];

  return (
    <div className="card flex flex-col gap-5 p-4 sm:p-5" data-testid="format-explorer">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-slate-300">
          {sourceChip ? (
            <>
              <span className="font-semibold text-white">{sourceChip.label}</span>
              {sourceChip.isInput ? (
                <>
                  {' '}
                  can become{' '}
                  <span className="font-semibold text-emerald-200">
                    {reach?.size ?? 0} {reach?.size === 1 ? 'format' : 'formats'}
                  </span>
                  . The dimmed ones are out of reach.
                </>
              ) : (
                <> is an output only: the app writes it but does not read it.</>
              )}
            </>
          ) : (
            <>Pick a format to see everything it can become.</>
          )}
        </p>
        {source && (
          <button type="button" className="btn-ghost -my-1" onClick={() => setSource(null)}>
            Clear
          </button>
        )}
      </div>

      {groups.map((group) => (
        <div key={group.category} className="flex flex-col gap-2">
          <p className="section-label">{group.title}</p>
          <div className="flex flex-wrap gap-2">
            {group.chips.map((chip) => {
              const state = stateOf(chip);
              const engine = state === 'target' ? reach?.get(chip.mime) : undefined;
              return (
                <button
                  key={chip.mime}
                  type="button"
                  data-testid="format-chip"
                  data-mime={chip.mime}
                  data-state={state}
                  aria-pressed={state === 'source'}
                  onClick={() => setSource(chip.mime === source ? null : chip.mime)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none ${CHIP_CLASS[state]}`}
                >
                  {chip.label}
                  {engine && (
                    <span
                      className={`text-[0.65rem] font-semibold tracking-wide uppercase ${ENGINE[engine].className}`}
                      title={ENGINE[engine].long}
                    >
                      {ENGINE[engine].short}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      {source && enginesUsed.length > 0 && (
        <p className="text-xs text-slate-500">
          {enginesUsed.map((engine, index) => (
            <span key={engine}>
              {index > 0 && ' · '}
              <span className={`font-semibold uppercase ${ENGINE[engine].className}`}>
                {ENGINE[engine].short}
              </span>{' '}
              {ENGINE[engine].long}
            </span>
          ))}
          . Shown is the first choice; the converter tries the next engine when one declines.
        </p>
      )}
      {!source && (
        <p className="text-xs text-slate-500">
          {groups.reduce((n, g) => n + g.chips.length, 0)} formats. Inputs are detected from their
          bytes, so a mislabeled file still lands in the right place ({labelForMime('image/heic')}{' '}
          named .jpg, say).
        </p>
      )}
    </div>
  );
}
