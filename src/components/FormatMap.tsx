import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { labelForMime } from '../core/formats';
import { isExperimentalPair, planCandidates, preferredTarget, validTargets } from '../core/planner';
import { registry } from '../core/run';
import type { HandlerStrategy, MimeType } from '../core/types';
import { useJobs } from '../store/jobs';
import { ENGINE, ENGINES } from './engines';
import { buildChips, type Chip } from './formatChips';
import { HELP } from './help';
import { PropertyGlyph, type GlyphName } from './icons';
import { InfoTip } from './InfoTip';

const GROUP_ICON: Record<'image' | 'audio' | 'video', GlyphName> = {
  image: 'image',
  audio: 'audio',
  video: 'video',
};

type ChipState = 'idle' | 'source' | 'target' | 'lab' | 'dimmed';

/*
 * Chips never change size: the engine is a fixed dot that only changes colour, so lighting a
 * format up cannot reflow its neighbours. `lab` is a target that only the experimental switch
 * offers: it stays on the map, dashed and dim, so the switch has something to promise.
 */
const CHIP_CLASS: Record<ChipState, string> = {
  idle: 'border-line bg-panel text-slate-300 hover:border-slate-500 hover:text-white',
  source: 'border-sky-400 bg-tint text-sky-100',
  target: 'border-emerald-400/60 bg-emerald-400/10 text-emerald-100',
  lab: 'border-dashed border-violet-400/60 bg-panel text-violet-200 opacity-55',
  dimmed: 'border-line bg-panel text-slate-500 opacity-30',
};

interface Reach {
  engine: HandlerStrategy | undefined;
  lab: boolean;
}

/**
 * The map itself: pick a format and every format it can become lights up, with a dot for the
 * engine that would do it; everything else dims. Built from the same planner the app uses, so
 * it cannot drift from what the converter actually offers.
 */
export function FormatMap() {
  const experimental = useJobs((state) => state.settings.experimental);
  const groups = useMemo(() => buildChips(true), []);
  const [source, setSource] = useState<MimeType | null>(null);

  const reach = useMemo(() => {
    if (!source) return null;
    const offered = new Map<MimeType, Reach>();
    for (const target of validTargets(registry, source, { experimental })) {
      const pair = { input: source, output: target };
      offered.set(target, {
        engine: planCandidates(registry, pair, { experimental })[0]?.strategy,
        lab: isExperimentalPair(registry, pair),
      });
    }
    // What the switch would add: reachable with experiments on, not offered right now.
    const lab = validTargets(registry, source, { experimental: true }).filter(
      (target) => !offered.has(target)
    );
    return { offered, lab: new Set(lab) };
  }, [source, experimental]);

  const stateOf = (chip: Chip): ChipState => {
    if (!source || !reach) return 'idle';
    if (chip.mime === source) return 'source';
    if (reach.offered.has(chip.mime)) return 'target';
    if (reach.lab.has(chip.mime)) return 'lab';
    return 'dimmed';
  };

  const chips = groups.flatMap((g) => g.chips);
  const sourceChip = source ? chips.find((chip) => chip.mime === source) : undefined;
  /** The short label the chip shows ("OGG" rather than "OGG (Vorbis)"). */
  const chipLabel = (mime: MimeType) =>
    chips.find((chip) => chip.mime === mime)?.label ?? labelForMime(mime);
  const sourceIsInput = sourceChip
    ? validTargets(registry, sourceChip.mime, { experimental: true }).length > 0
    : false;
  const preferred =
    source && sourceIsInput
      ? preferredTarget(source, validTargets(registry, source, { experimental }))
      : null;

  /* Targets grouped by the engine that would do them, for the notes under the map. */
  const byEngine = ENGINES.map((engine) => ({
    engine,
    targets: [...(reach?.offered ?? [])]
      .filter(([, r]) => r.engine === engine && !r.lab)
      .map(([mime]) => chipLabel(mime)),
  })).filter((entry) => entry.targets.length > 0);
  const labOffered = [...(reach?.offered ?? [])]
    .filter(([, r]) => r.lab)
    .map(([mime]) => chipLabel(mime));
  const labWaiting = [...(reach?.lab ?? [])].map((mime) => chipLabel(mime));

  return (
    <div className="flex flex-1 flex-col gap-3 text-[13px]" data-testid="format-map">
      <div className="flex items-start justify-between gap-2 text-xs text-slate-400">
        <p>
          {groups.reduce((sum, group) => sum + group.chips.length, 0)} formats. Pick one to see
          every format it can become here.
        </p>
        <InfoTip text={HELP.formats} label="About the format map" testId="info-formats" />
      </div>

      <div className="flex min-h-8 items-center gap-2 text-[15px] font-semibold" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={source ?? 'none'}
            className="flex min-w-0 flex-1 items-center gap-2"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
          >
            {sourceChip ? (
              <>
                {/* Real spaces between the spans: flex ignores them, the text does not. */}
                <span className="shrink-0 rounded-[7px] border-[1.5px] border-sky-400 bg-tint px-2.5 py-0.5 text-sky-200">
                  {sourceChip.label}
                </span>{' '}
                {sourceIsInput ? (
                  <>
                    <span className="font-normal text-slate-500">can become</span>{' '}
                    <span className="text-emerald-300">
                      {reach?.offered.size ?? 0} {reach?.offered.size === 1 ? 'format' : 'formats'}
                    </span>{' '}
                    {reach && reach.lab.size > 0 && (
                      <span
                        className="inline-flex items-center gap-0.5 text-xs text-violet-300 opacity-80"
                        title={`${reach.lab.size} more with Experimental on`}
                      >
                        +{reach.lab.size}
                        <PropertyGlyph icon="flask" className="size-3.5" />
                        <span className="sr-only"> more with Experimental on</span>
                      </span>
                    )}
                  </>
                ) : (
                  <span className="font-normal text-slate-500">is an output only</span>
                )}
              </>
            ) : (
              <span className="text-sm font-normal text-slate-500">Nothing picked yet.</span>
            )}
          </motion.span>
        </AnimatePresence>
        <button
          type="button"
          className={`shrink-0 text-xs font-medium text-slate-400 transition hover:text-white ${source ? '' : 'invisible'}`}
          onClick={() => setSource(null)}
          tabIndex={source ? 0 : -1}
        >
          Clear
        </button>
      </div>

      {groups.map((group) => (
        <div key={group.category} className="flex flex-col gap-1.5">
          <p className="section-label flex items-center gap-1.5 text-[0.62rem]">
            <PropertyGlyph icon={GROUP_ICON[group.category]} className="size-3.5" toned />
            {group.title}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {group.chips.map((chip) => {
              const state = stateOf(chip);
              const reached = state === 'target' ? reach?.offered.get(chip.mime) : undefined;
              const engine = reached?.engine;
              const lab = reached?.lab === true;
              const dot = engine
                ? ENGINE[engine].dot
                : state === 'source'
                  ? 'bg-sky-300'
                  : state === 'lab'
                    ? 'bg-violet-400/60'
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
                      : state === 'lab'
                        ? `${chip.label}: with Experimental on`
                        : undefined
                  }
                  onClick={() => setSource(chip.mime === source ? null : chip.mime)}
                  className={`inline-flex h-8 w-16 shrink-0 items-center justify-center gap-1.5 rounded-[7px] border-[1.5px] text-[11px] font-bold transition-[color,background-color,border-color,opacity] duration-300 ease-out focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none ${CHIP_CLASS[state]} ${lab ? 'border-dashed border-violet-400/70 bg-violet-400/10 text-violet-100' : ''}`}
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

      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-400">
        {ENGINES.map((engine) => (
          <span key={engine} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={`size-1.5 rounded-full ${ENGINE[engine].dot}`} />
            <strong className={`uppercase ${ENGINE[engine].text}`}>{ENGINE[engine].short}</strong>
            {ENGINE[engine].long}
          </span>
        ))}
      </div>
      <p className="text-[11px] text-slate-500">
        dot = first choice; the next engine is tried if it declines · dashed violet = experimental
        {experimental ? '' : ' (dimmer while the switch is off)'}
      </p>

      <AnimatePresence initial={false}>
        {sourceChip && sourceIsInput && (
          <motion.div
            key={sourceChip.mime}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="flex flex-1 flex-col gap-3"
            data-testid="format-notes"
          >
            <hr className="border-line" />
            <ul className="flex flex-col gap-2 text-xs">
              {byEngine.map((entry) => (
                <li key={entry.engine} className="flex items-start gap-2.5">
                  <PropertyGlyph
                    icon={ENGINE[entry.engine].icon}
                    className={`mt-0.5 size-[15px] shrink-0 ${ENGINE[entry.engine].text}`}
                  />
                  <p>
                    <strong className="text-slate-100">{entry.targets.join(' · ')}</strong>{' '}
                    <span className="text-slate-400">— {ENGINE[entry.engine].note}</span>
                  </p>
                </li>
              ))}
              {labOffered.length > 0 && (
                <li className="flex items-start gap-2.5">
                  <PropertyGlyph icon="flask" className="mt-0.5 size-[15px] shrink-0" toned />
                  <p>
                    <strong className="text-slate-100">{labOffered.join(' · ')}</strong>{' '}
                    <span className="text-slate-400">— experimental; still being refined.</span>
                  </p>
                </li>
              )}
              {labWaiting.length > 0 && (
                <li className="flex items-start gap-2.5 opacity-70">
                  <PropertyGlyph icon="flask" className="mt-0.5 size-[15px] shrink-0" toned />
                  <p>
                    <strong className="text-slate-100">{labWaiting.join(' · ')}</strong>{' '}
                    <span className="text-slate-400">
                      — experimental; switch Experimental on to offer these.
                    </span>
                  </p>
                </li>
              )}
            </ul>
            {preferred && (
              <div className="mt-auto rounded-xl border-[1.5px] border-dashed border-line px-3.5 py-3 text-center">
                <p className="font-semibold text-slate-100">Drop a {sourceChip.label} to start</p>
                <p className="text-xs text-slate-500">
                  It lands in the queue with {labelForMime(preferred)} pre-selected.
                </p>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
