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
import { PropertyGlyph } from './icons';
import { compact } from './optionsSummary';

const TOGGLE_TEST_IDS: Record<ToggleKey, string> = {
  metadata: 'keep-metadata',
  keepGps: 'keep-gps',
  keepIcc: 'keep-icc',
  keepArtwork: 'keep-artwork',
};

const BEFORE: Record<Presence, { text: string; className: string; glyph: string }> = {
  present: { text: 'Present', className: 'text-sky-200', glyph: 'text-sky-300' },
  absent: { text: 'None', className: 'text-slate-500', glyph: 'text-slate-700' },
  unknown: { text: 'Unknown', className: 'text-slate-500', glyph: 'text-slate-600' },
};

const AFTER: Record<AfterState, { text: string; className: string; glyph: string }> = {
  kept: { text: 'Kept', className: 'text-emerald-200', glyph: 'text-emerald-300' },
  changed: { text: 'Changed', className: 'text-amber-200', glyph: 'text-amber-300' },
  removed: { text: 'Removed', className: 'text-rose-200', glyph: 'text-rose-300/70' },
  absent: { text: 'None', className: 'text-slate-500', glyph: 'text-slate-700' },
  unknown: { text: 'Unknown', className: 'text-slate-500', glyph: 'text-slate-600' },
};

function Cell({ row, side }: { row: PropertyRow; side: 'before' | 'after' }) {
  const style = side === 'before' ? BEFORE[row.before.state] : AFTER[row.after.state];
  const detail = side === 'before' ? row.before.detail : row.after.detail;
  return (
    <div className="flex min-w-0 items-start gap-2">
      <PropertyGlyph icon={row.icon} className={`mt-0.5 size-4 shrink-0 ${style.glyph}`} />
      <div className="min-w-0">
        <p className={`text-xs font-medium ${style.className}`}>{style.text}</p>
        {detail && <p className="text-xs leading-snug text-slate-500">{detail}</p>}
      </div>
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
  const target = job.target;
  const input = job.detection?.mime ?? null;
  if (!target || !input) return null;

  const category = formatForMime(input)?.category;
  const toggleCategory = category === 'audio' || category === 'video' ? category : 'image';
  const engine = planCandidates(registry, { input, output: target })[0]?.strategy;
  const rows = describeProperties(job.facts, { target, options: job.options, stripAll, engine });

  const flip = (key: ToggleKey, on: boolean) => {
    const patch = toggleToOptions(key, on, toggleCategory);
    const next: ConvertOptions = { ...job.options };
    for (const name of Object.keys(patch) as Array<keyof ConvertOptions>) delete next[name];
    updateJob(job.id, { options: { ...next, ...compact<ConvertOptions>(patch) } });
  };

  return (
    <div className="sm:col-span-2" data-testid="properties-panel">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="section-label">Properties and metadata</p>
        <p className="text-xs text-slate-500">
          {labelForMime(input)} → {labelForMime(target)}
        </p>
      </div>

      {job.facts === null && (
        <p className="mt-2 text-xs text-slate-500" data-testid="properties-probing">
          Inspecting the file…
        </p>
      )}

      {rows.length > 0 && (
        <div className="mt-2 overflow-hidden rounded-lg border border-slate-800/80">
          <div className="hidden grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_3rem] gap-x-3 bg-slate-900/60 px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.12em] text-slate-500 uppercase sm:grid">
            <span>Property</span>
            <span>In your file</span>
            <span>In the result</span>
            <span>Keep</span>
          </div>
          <ul>
            {rows.map((row) => {
              const toggle = row.toggle;
              return (
                <li
                  key={row.id}
                  data-testid={`prop-${row.id}`}
                  data-before={row.before.state}
                  data-after={row.after.state}
                  className="grid grid-cols-[minmax(0,1fr)_3rem] gap-x-3 gap-y-1.5 border-t border-slate-800/80 px-3 py-2.5 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_3rem] sm:items-start"
                >
                  <p className="text-sm text-slate-200 sm:col-start-1 sm:row-start-1 sm:pt-0.5">
                    {row.label}
                  </p>
                  <div className="row-span-3 flex items-start justify-end sm:col-start-4 sm:row-span-1 sm:row-start-1 sm:justify-start">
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
                  <div className="col-start-1 flex items-center gap-2 sm:col-start-2 sm:row-start-1 sm:items-start">
                    <span className="w-14 shrink-0 text-[0.65rem] tracking-wide text-slate-600 uppercase sm:hidden">
                      Before
                    </span>
                    <Cell row={row} side="before" />
                  </div>
                  <div className="col-start-1 flex items-center gap-2 sm:col-start-3 sm:row-start-1 sm:items-start">
                    <span className="w-14 shrink-0 text-[0.65rem] tracking-wide text-slate-600 uppercase sm:hidden">
                      After
                    </span>
                    <Cell row={row} side="after" />
                  </div>
                  {toggle?.disabled && toggle.reason && (
                    <p className="col-span-2 text-xs text-slate-600 sm:col-span-4 sm:row-start-2">
                      {toggle.reason}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {job.facts !== null && rows.length === 0 && (
        <p className="mt-2 text-xs text-slate-500">
          Nothing to decide for this pair; the result card lists anything that was changed.
        </p>
      )}
    </div>
  );
}
