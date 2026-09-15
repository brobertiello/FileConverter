import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import {
  describeProperties,
  toggleToOptions,
  type AfterState,
  type Presence,
  type PropertyRow,
  type ToggleKey,
} from '../core/facts';
import { formatForMime, labelForMime } from '../core/formats';
import { planCandidates } from '../core/planner';
import { registry } from '../core/run';
import type { ConvertOptions } from '../core/types';
import { useJobs, type Job } from '../store/jobs';
import { HELP } from './help';
import { PropertyGlyph } from './icons';
import { InfoTip } from './InfoTip';
import { compact } from './optionsSummary';

const TOGGLE_TEST_IDS: Record<ToggleKey, string> = {
  metadata: 'keep-metadata',
  keepGps: 'keep-gps',
  keepIcc: 'keep-icc',
  keepArtwork: 'keep-artwork',
};

const BEFORE: Record<Presence, { text: string; className: string }> = {
  present: { text: 'Present', className: 'text-slate-100' },
  absent: { text: 'None', className: 'text-slate-500' },
  unknown: { text: 'Unknown', className: 'text-slate-500' },
};

/* The glyph on each row takes the colour of the outcome: green stays, rose goes, amber changes. */
const AFTER: Record<AfterState, { text: string; className: string; glyph: string }> = {
  kept: { text: 'Kept', className: 'text-emerald-300', glyph: 'text-emerald-300' },
  changed: { text: 'Changed', className: 'text-amber-300', glyph: 'text-amber-300' },
  removed: { text: 'Removed', className: 'text-rose-300', glyph: 'text-rose-300/80' },
  absent: { text: 'None', className: 'text-slate-500', glyph: 'text-slate-600' },
  unknown: { text: 'Unknown', className: 'text-slate-500', glyph: 'text-slate-600' },
};

const GRID = 'grid-cols-[minmax(0,1.3fr)_3.75rem_5.25rem_2.25rem]';

function Cell({ row, side }: { row: PropertyRow; side: 'before' | 'after' }) {
  const style = side === 'before' ? BEFORE[row.before.state] : AFTER[row.after.state];
  const detail = side === 'before' ? row.before.detail : row.after.detail;
  return (
    <div className="min-w-0">
      <p className={`font-semibold transition-colors duration-300 ${style.className}`}>
        {style.text}
      </p>
      {detail && <p className="text-[11px] leading-snug text-slate-500">{detail}</p>}
    </div>
  );
}

/**
 * What the file holds and what the result will hold, property by property, with the switches
 * that decide it (handoff §6 made concrete). Rows come from `describeProperties`, which is pure;
 * this component only renders them and writes the chosen options back onto the job.
 */
export function PropertiesPanel({ job }: { job: Job }) {
  const updateJob = useJobs((state) => state.updateJob);
  const stripAll = useJobs((state) => state.settings.stripAllMetadata);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const target = job.target;
  const input = job.detection?.mime ?? null;
  if (!target || !input) return null;

  const category = formatForMime(input)?.category;
  const toggleCategory = category === 'audio' || category === 'video' ? category : 'image';
  const engine = planCandidates(registry, { input, output: target })[0]?.strategy;
  const rows = describeProperties(job.facts, {
    target,
    options: job.options,
    stripAll,
    engine,
    hasAttachment: job.attachment !== null,
    parts: job.parts?.length,
  });

  const flip = (key: ToggleKey, on: boolean) => {
    const patch = toggleToOptions(key, on, toggleCategory);
    const next: ConvertOptions = { ...job.options };
    for (const name of Object.keys(patch) as Array<keyof ConvertOptions>) delete next[name];
    updateJob(job.id, { options: { ...next, ...compact<ConvertOptions>(patch) } });
  };

  return (
    <div className="flex flex-col gap-2" data-testid="properties-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="section-label">Properties and metadata</p>
        <span className="flex items-center gap-1.5 text-[11px] text-slate-500">
          {labelForMime(input)} → {labelForMime(target)}
          <InfoTip text={HELP.properties} label="How to read this table" testId="info-properties" />
        </span>
      </div>

      {job.facts === null && (
        <p className="text-xs text-slate-500" data-testid="properties-probing" aria-busy="true">
          Inspecting the file…
        </p>
      )}

      {rows.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="overflow-hidden rounded-[10px] border border-line text-xs"
        >
          <div
            className={`grid gap-x-2 bg-well px-3 py-1.5 text-[0.62rem] font-semibold tracking-[0.1em] text-slate-500 uppercase ${GRID}`}
            aria-hidden="true"
          >
            <span>Property</span>
            <span>In file</span>
            <span>In result</span>
            <span>Keep</span>
          </div>
          <ul className="rows">
            {rows.map((row) => {
              const toggle = row.toggle;
              const showing = open.has(row.id);
              return (
                <li
                  key={row.id}
                  data-testid={`prop-${row.id}`}
                  data-before={row.before.state}
                  data-after={row.after.state}
                  className={`grid items-start gap-x-2 gap-y-1 px-3 py-2 ${GRID}`}
                >
                  <p className="flex min-w-0 items-start gap-1.5 text-slate-200">
                    <PropertyGlyph
                      icon={row.icon}
                      className={`mt-px size-3.5 shrink-0 transition-colors duration-300 ${AFTER[row.after.state].glyph}`}
                    />
                    <span className="min-w-0 leading-snug [overflow-wrap:anywhere]">
                      {row.label}
                    </span>
                    {row.details && (
                      <button
                        type="button"
                        className={`btn-icon size-5 shrink-0 ${showing ? 'bg-slate-800 text-sky-300' : ''}`}
                        aria-label={`${showing ? 'Hide' : 'Show'} ${row.label.toLowerCase()} details`}
                        aria-expanded={showing}
                        data-testid={`details-${row.id}`}
                        onClick={() =>
                          setOpen((current) => {
                            const next = new Set(current);
                            if (next.has(row.id)) next.delete(row.id);
                            else next.add(row.id);
                            return next;
                          })
                        }
                      >
                        <PropertyGlyph icon="eye" className="size-3" />
                      </button>
                    )}
                  </p>
                  <Cell row={row} side="before" />
                  <Cell row={row} side="after" />
                  <div className="flex justify-end">
                    {toggle && (
                      <input
                        type="checkbox"
                        role="switch"
                        className="switch"
                        data-testid={TOGGLE_TEST_IDS[toggle.key]}
                        aria-label={`Keep ${row.label.toLowerCase()}`}
                        checked={toggle.on}
                        disabled={toggle.disabled === true}
                        title={toggle.reason ?? ''}
                        onChange={(event) => flip(toggle.key, event.target.checked)}
                      />
                    )}
                  </div>
                  <AnimatePresence initial={false}>
                    {toggle?.disabled && toggle.reason && (
                      <motion.p
                        key="reason"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.18 }}
                        className="col-span-4 overflow-hidden text-[11px] text-slate-500"
                      >
                        {toggle.reason}
                      </motion.p>
                    )}
                  </AnimatePresence>
                  <AnimatePresence initial={false}>
                    {row.details && showing && (
                      <motion.div
                        key="details"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.22, ease: 'easeOut' }}
                        className="col-span-4 overflow-hidden"
                      >
                        <div
                          className="mt-1 rounded-md bg-well p-2.5"
                          data-testid={`details-panel-${row.id}`}
                        >
                          {row.details.kind === 'list' ? (
                            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                              {row.details.items.map((item) => (
                                <div key={item.label} className="contents">
                                  <dt className="text-slate-500">{item.label}</dt>
                                  <dd className="break-words text-slate-200">{item.value}</dd>
                                </div>
                              ))}
                            </dl>
                          ) : (
                            <figure className="flex items-center gap-3">
                              <img
                                src={row.details.dataUrl}
                                alt="Album art"
                                className="size-20 rounded-md bg-slate-800 object-cover"
                              />
                              <figcaption className="text-slate-500">
                                {row.details.caption}
                              </figcaption>
                            </figure>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </li>
              );
            })}
          </ul>
        </motion.div>
      )}

      {job.facts !== null && rows.length === 0 && (
        <p className="text-xs text-slate-500">
          Nothing to decide for this pair; the result lists anything that was changed.
        </p>
      )}
    </div>
  );
}
