import { FORMATS, type FormatInfo } from '../core/formats';
import { validTargets } from '../core/planner';
import { registry } from '../core/run';
import type { MimeType } from '../core/types';

export interface Chip {
  mime: MimeType;
  label: string;
  category: FormatInfo['category'];
  isInput: boolean;
}
/** Every format the app reads or writes, grouped, computed from the registry per switch state. */
export function buildChips(experimental: boolean): Array<{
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

/** How many formats the map shows for the current switch state. */
export function countFormats(experimental: boolean): number {
  return buildChips(experimental).reduce((sum, group) => sum + group.chips.length, 0);
}
