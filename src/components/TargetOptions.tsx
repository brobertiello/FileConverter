import { useMemo } from 'react';
import { assessTarget } from '../core/assess';
import { formatForMime, labelForMime } from '../core/formats';
import { isExperimentalPair, validTargets } from '../core/planner';
import { registry } from '../core/run';
import type { MediaCategory, MimeType } from '../core/types';
import { useDevice } from '../store/device';
import { useJobs, type Job } from '../store/jobs';
import { ENGINE } from './engines';
import type { GlyphName } from './icons';
import type { SelectGroup, SelectOption } from './Select';
import { useTargetEngines } from './usePreflight';

/** The tag on an option only the experimental switch offers. */
export const EXPERIMENTAL_BADGE = {
  badge: 'experimental',
  badgeClass: 'border-violet-400/50 text-violet-300',
} as const;

/** Under a locked tab: what would unlock it. */
export const LOCKED_NOTE = 'Turn on Experimental at the bottom of the page to use these.';

const GROUP: Record<Exclude<MediaCategory, 'other'>, { label: string; icon: GlyphName }> = {
  image: { label: 'Images', icon: 'image' },
  audio: { label: 'Audio', icon: 'audio' },
  video: { label: 'Video', icon: 'video' },
};
const ORDER: readonly MediaCategory[] = ['image', 'audio', 'video', 'other'];

/**
 * A job's targets for the dropdowns in the row and the inspector, as tabs by what they are,
 * the source's own kind first. Each option names the engine that would do it ("MP4 · stream
 * copy") in that engine's colour. Targets only the experimental switch offers are listed too,
 * tagged and disabled while the switch is off; a tab with nothing else in it is locked, with
 * a line saying what unlocks it. One group goes without a tab bar.
 */
export function useTargetGroups(job: Job): SelectGroup[] {
  const engines = useTargetEngines(job);
  const measured = useDevice((state) => state.measured);
  const experimental = useJobs((state) => state.settings.experimental);
  const kind = job.parts ? 'sequence' : 'file';
  const mime = job.detection?.mime ?? null;
  const targets = job.targets;
  return useMemo(() => {
    // What the switch would add: reachable with it on, not offered right now.
    const offered = new Set(targets);
    const lab: MimeType[] =
      mime && !experimental
        ? validTargets(registry, mime, { experimental: true, kind }).filter(
            (target) => !offered.has(target)
          )
        : [];
    const buckets = new Map<MediaCategory, SelectOption[]>();
    const put = (target: MimeType, locked: boolean) => {
      const category = formatForMime(target)?.category ?? 'other';
      const engine = locked
        ? (assessTarget(job, target, measured, true)?.engine ?? null)
        : (engines.get(target) ?? null);
      const lab = mime
        ? isExperimentalPair(registry, { input: mime, output: target }, { kind })
        : false;
      const option: SelectOption = {
        value: target,
        label: labelForMime(target),
        dot: engine ? ENGINE[engine].dot : 'bg-slate-600',
        ...(engine ? { hint: ENGINE[engine].long } : {}),
        ...(lab || locked ? EXPERIMENTAL_BADGE : {}),
        ...(locked ? { disabled: true } : {}),
      };
      const bucket = buckets.get(category);
      if (bucket) bucket.push(option);
      else buckets.set(category, [option]);
    };
    for (const target of targets) put(target, false);
    for (const target of lab) put(target, true);

    const own = mime ? (formatForMime(mime)?.category ?? null) : null;
    const categories = [...(own ? [own] : []), ...ORDER.filter((c) => c !== own)];
    const groups: SelectGroup[] = categories
      .filter((category) => buckets.has(category))
      .map((category) => {
        const options = buckets.get(category)!;
        const locked = options.every((option) => option.disabled);
        return {
          ...(category === 'other' ? {} : GROUP[category]),
          options,
          ...(locked ? { locked: true, note: LOCKED_NOTE } : {}),
        };
      });
    return groups.length === 1 ? [{ options: groups[0]!.options }] : groups;
  }, [job, targets, engines, measured, experimental, mime, kind]);
}
