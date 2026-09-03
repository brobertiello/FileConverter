import { useMemo, useState } from 'react';
import { FORMATS, type FormatInfo } from '../core/formats';
import { planCandidates, validTargets } from '../core/planner';
import { registry } from '../core/run';
import type { HandlerStrategy, MimeType } from '../core/types';

const ENGINES: HandlerStrategy[] = ['remux', 'native', 'wasm', 'ffmpeg'];

const ENGINE: Record<HandlerStrategy, { short: string; long: string; dot: string; text: string }> =
  {
    remux: {
      short: 'copy',
      long: 'stream copy, no re-encode',
      dot: 'bg-emerald-400',
      text: 'text-emerald-300',
    },
    native: {
      short: 'native',
      long: "the browser's own codecs",
      dot: 'bg-sky-400',
      text: 'text-sky-300',
    },
    wasm: {
      short: 'wasm',
      long: 'a small WebAssembly codec',
      dot: 'bg-violet-400',
      text: 'text-violet-300',
    },
    ffmpeg: {
      short: 'ffmpeg',
      long: 'the ffmpeg.wasm fallback',
      dot: 'bg-amber-400',
      text: 'text-amber-300',
    },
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

/*
 * Chips never change size: the engine is a fixed dot that only changes colour, so lighting a
 * format up cannot reflow its neighbours. Colours and opacity ease over 300 ms.
 */
const CHIP_CLASS: Record<ChipState, string> = {
  idle: 'border-slate-700 bg-slate-900/60 text-slate-200 hover:border-slate-500 hover:text-white',
  source: 'border-sky-300 bg-sky-400/15 text-white ring-2 ring-sky-400/40',
  target: 'border-emerald-400/60 bg-emerald-400/10 text-emerald-100',
  dimmed: 'border-slate-800 bg-slate-950/40 text-slate-500 opacity-45',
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

  return (
    <div className="card flex flex-col gap-5 p-4 sm:p-5" data-testid="format-explorer">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-300" aria-live="polite">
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
        <button
          type="button"
          className={`btn-ghost -my-1 transition-opacity duration-300 ${source ? '' : 'invisible opacity-0'}`}
          onClick={() => setSource(null)}
          tabIndex={source ? 0 : -1}
        >
          Clear
        </button>
      </div>

      {groups.map((group) => (
        <div key={group.category} className="flex flex-col gap-2">
          <p className="section-label">{group.title}</p>
          <div className="flex flex-wrap gap-2">
            {group.chips.map((chip) => {
              const state = stateOf(chip);
              const engine = state === 'target' ? reach?.get(chip.mime) : undefined;
              const dot = engine
                ? ENGINE[engine].dot
                : state === 'source'
                  ? 'bg-sky-300'
                  : 'bg-slate-700';
              return (
                <button
                  key={chip.mime}
                  type="button"
                  data-testid="format-chip"
                  data-mime={chip.mime}
                  data-state={state}
                  data-engine={engine ?? ''}
                  aria-pressed={state === 'source'}
                  title={engine ? `${chip.label}: ${ENGINE[engine].long}` : undefined}
                  onClick={() => setSource(chip.mime === source ? null : chip.mime)}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm transition-[color,background-color,border-color,opacity,box-shadow] duration-300 ease-out focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none ${CHIP_CLASS[state]}`}
                >
                  <span
                    aria-hidden="true"
                    className={`size-1.5 shrink-0 rounded-full transition-colors duration-300 ${dot}`}
                  />
                  {chip.label}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <div className="flex flex-col gap-1.5 text-xs text-slate-500">
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          {ENGINES.map((engine) => (
            <span key={engine} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className={`size-1.5 rounded-full ${ENGINE[engine].dot}`} />
              <span className={`font-semibold uppercase ${ENGINE[engine].text}`}>
                {ENGINE[engine].short}
              </span>
              {ENGINE[engine].long}
            </span>
          ))}
        </p>
        <p>
          The dot shows the first choice; the converter tries the next engine when one declines.
          Inputs are detected from their bytes, so a mislabeled file still lands in the right place.
        </p>
      </div>
    </div>
  );
}
