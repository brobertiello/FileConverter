import { AnimatePresence, motion } from 'motion/react';
import { useId, useMemo, useState } from 'react';
import { FORMATS, type FormatInfo } from '../core/formats';
import { isExperimentalPair, planCandidates, validTargets } from '../core/planner';
import { registry } from '../core/run';
import type { HandlerStrategy, MimeType } from '../core/types';
import { useJobs } from '../store/jobs';
import { HELP } from './help';
import { InfoTip } from './InfoTip';

const ENGINES: HandlerStrategy[] = ['remux', 'native', 'wasm', 'ffmpeg'];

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

interface Chip {
  mime: MimeType;
  label: string;
  category: FormatInfo['category'];
  isInput: boolean;
}

/** Every format the app reads or writes, grouped, computed from the registry per switch state. */
function buildChips(experimental: boolean): Array<{
  category: 'image' | 'audio' | 'video';
  title: string;
  chips: Chip[];
}> {
  const outputs = new Set<MimeType>();
  const inputs = new Map<MimeType, MimeType[]>();
  for (const format of Object.values(FORMATS)) {
    const targets = validTargets(registry, format.mime, { experimental });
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
        label: f.label.replace(/\s*\(.*\)$/, ''),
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
  idle: 'border-slate-700/80 bg-slate-900/50 text-slate-300 hover:border-slate-500 hover:text-white',
  source: 'border-sky-300 bg-sky-400/15 text-white ring-2 ring-sky-400/40',
  target: 'border-emerald-400/60 bg-emerald-400/10 text-emerald-100',
  dimmed: 'border-slate-800 bg-slate-950/40 text-slate-500 opacity-45',
};

/**
 * The format map at the bottom of the page: pick a format and every format it can become lights
 * up, with a dot for the engine that would do it; everything else dims. Built from the same
 * planner the app uses, so it cannot drift from what the converter actually offers.
 */
const COLLAPSED_KEY = 'convert.formats-collapsed';

/** Whether the map was folded away last time; a per-browser convenience, nothing more. */
function readCollapsed(): boolean {
  try {
    return globalThis.localStorage?.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCollapsed(collapsed: boolean): void {
  try {
    if (collapsed) globalThis.localStorage?.setItem(COLLAPSED_KEY, '1');
    else globalThis.localStorage?.removeItem(COLLAPSED_KEY);
  } catch {
    // storage blocked: the fold still works for this page load
  }
}

export function FormatExplorer() {
  const experimental = useJobs((state) => state.settings.experimental);
  const groups = useMemo(() => buildChips(experimental), [experimental]);
  const [source, setSource] = useState<MimeType | null>(null);
  const [open, setOpen] = useState(() => !readCollapsed());
  const mapId = useId();
  const toggle = () => {
    setOpen((current) => {
      writeCollapsed(current);
      return !current;
    });
  };

  const reach = useMemo(() => {
    if (!source) return null;
    const options = { experimental };
    const map = new Map<MimeType, { engine: HandlerStrategy | undefined; lab: boolean }>();
    for (const target of validTargets(registry, source, options)) {
      const pair = { input: source, output: target };
      map.set(target, {
        engine: planCandidates(registry, pair, options)[0]?.strategy,
        lab: isExperimentalPair(registry, pair),
      });
    }
    return map;
  }, [source, experimental]);

  const stateOf = (chip: Chip): ChipState => {
    if (!source) return 'idle';
    if (chip.mime === source) return 'source';
    return reach?.has(chip.mime) ? 'target' : 'dimmed';
  };

  const sourceChip = source
    ? groups.flatMap((g) => g.chips).find((chip) => chip.mime === source)
    : undefined;
  const formatCount = groups.reduce((sum, group) => sum + group.chips.length, 0);
  const canClear = open && source !== null;

  return (
    <section
      className="flex flex-col border-t border-slate-800/80 pt-5"
      data-testid="format-explorer"
      data-open={open ? 'true' : 'false'}
      aria-label="Format map"
    >
      <div className="flex min-h-6 items-center justify-between gap-x-3">
        <button
          type="button"
          className="group -ml-1 flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-0.5 text-left text-sm text-slate-300 transition hover:text-white focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none"
          data-testid="formats-toggle"
          aria-expanded={open}
          aria-controls={mapId}
          onClick={toggle}
        >
          <motion.svg
            viewBox="0 0 20 20"
            className="size-4 shrink-0 text-slate-500 transition-colors group-hover:text-slate-300"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            animate={{ rotate: open ? 0 : -90 }}
            transition={{ duration: 0.2 }}
          >
            <path d="m5 7.5 5 5 5-5" />
          </motion.svg>
          <span aria-live="polite">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={open ? (source ?? 'none') : 'closed'}
                className="inline-block"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
              >
                {!open ? (
                  <>
                    <span className="font-semibold text-white">Formats.</span>{' '}
                    <span className="text-slate-400">
                      {formatCount} formats; open to see what each can become.
                    </span>
                  </>
                ) : sourceChip ? (
                  sourceChip.isInput ? (
                    <>
                      <span className="font-semibold text-white">{sourceChip.label}</span> can
                      become{' '}
                      <span className="font-semibold text-emerald-200">
                        {reach?.size ?? 0} {reach?.size === 1 ? 'format' : 'formats'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="font-semibold text-white">{sourceChip.label}</span> is an
                      output only
                    </>
                  )
                ) : (
                  <>
                    <span className="font-semibold text-white">Formats.</span> Pick one to see what
                    it can become.
                  </>
                )}
              </motion.span>
            </AnimatePresence>
          </span>
        </button>
        <span className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            className={`text-xs text-slate-500 transition hover:text-white ${canClear ? '' : 'invisible'}`}
            onClick={() => setSource(null)}
            tabIndex={canClear ? 0 : -1}
          >
            Clear
          </button>
          <InfoTip text={HELP.formats} label="About the format map" testId="info-formats" />
        </span>
      </div>

      {/* Stays mounted at zero height when folded: unmounting after the animation would also
          remove the gap above it, a last-frame snap. */}
      <motion.div
        id={mapId}
        data-testid="formats-map"
        initial={false}
        animate={{ height: open ? 'auto' : 0, opacity: open ? 1 : 0 }}
        transition={{
          height: { duration: 0.28, ease: [0.22, 1, 0.36, 1] },
          opacity: { duration: 0.2 },
        }}
        className="overflow-hidden"
        aria-hidden={!open}
        inert={!open}
      >
        <div className="flex flex-col gap-3 pt-3">
          {groups.map((group) => (
            <div key={group.category} className="flex flex-wrap items-center gap-1.5">
              <span className="section-label w-14 shrink-0">{group.title}</span>
              {group.chips.map((chip) => {
                const state = stateOf(chip);
                const reached = state === 'target' ? reach?.get(chip.mime) : undefined;
                const engine = reached?.engine;
                const lab = reached?.lab === true;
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
                    data-experimental={lab ? 'true' : 'false'}
                    aria-pressed={state === 'source'}
                    title={
                      engine
                        ? `${chip.label}: ${ENGINE[engine].long}${lab ? ' (experimental)' : ''}`
                        : undefined
                    }
                    onClick={() => setSource(chip.mime === source ? null : chip.mime)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs transition-[color,background-color,border-color,opacity,box-shadow] duration-300 ease-out focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none ${CHIP_CLASS[state]} ${lab ? 'border-dashed border-violet-400/60 text-violet-100' : ''}`}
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
          ))}

          <p className="flex flex-wrap gap-x-3 gap-y-1 text-[0.7rem] text-slate-500">
            {ENGINES.map((engine) => (
              <span key={engine} className="inline-flex items-center gap-1">
                <span
                  aria-hidden="true"
                  className={`size-1.5 rounded-full ${ENGINE[engine].dot}`}
                />
                <span className={`font-semibold uppercase ${ENGINE[engine].text}`}>
                  {ENGINE[engine].short}
                </span>
                {ENGINE[engine].long}
              </span>
            ))}
            <span>· dot = first choice; the next engine is tried if it declines</span>
            {experimental && (
              <span className="inline-flex items-center gap-1">
                <span
                  aria-hidden="true"
                  className="inline-block size-3 rounded-full border border-dashed border-violet-400/60"
                />
                experimental
              </span>
            )}
          </p>
        </div>
      </motion.div>
    </section>
  );
}
