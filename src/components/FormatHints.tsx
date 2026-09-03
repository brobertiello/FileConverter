import { FORMATS } from '../core/formats';
import { validTargets } from '../core/planner';
import { registry } from '../core/run';

const CATEGORY_LABELS: Record<'image' | 'audio' | 'video', string> = {
  image: 'Images',
  audio: 'Audio',
  video: 'Video',
};

/** Input formats with at least one reachable target, grouped by category. Computed once. */
const GROUPS = (['image', 'audio', 'video'] as const)
  .map((category) => ({
    category,
    label: CATEGORY_LABELS[category],
    formats: Object.values(FORMATS)
      .filter((f) => f.category === category && validTargets(registry, f.mime).length > 0)
      .map((f) => f.label.replace(/\s*\(.*\)$/, '')),
  }))
  .filter((group) => group.formats.length > 0);

/** "What can I drop?" — derived from the handler registry, so it never drifts from the truth. */
export function FormatHints() {
  return (
    <div className="grid gap-x-6 gap-y-3 sm:grid-cols-3" data-testid="format-hints">
      {GROUPS.map((group) => (
        <div key={group.category} className="flex flex-col gap-1.5">
          <p className="section-label">{group.label}</p>
          <p className="text-sm leading-relaxed text-slate-400">{group.formats.join(' · ')}</p>
        </div>
      ))}
    </div>
  );
}
