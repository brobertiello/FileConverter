import { LEGAL_GATES, isGateOpen } from '../config/legal';
import { formatForMime } from './formats';
import type { HandlerRegistry } from './registry';
import {
  STRATEGY_ORDER,
  type ConversionPair,
  type HandlerCost,
  type HandlerManifest,
  type HandlerStrategy,
  type LegalGate,
  type MediaCategory,
  type MimeType,
} from './types';

export interface PlannerOptions {
  /** Override the legal gates (tests, or a future "advanced" toggle). */
  gates?: Readonly<Record<LegalGate, boolean>>;
  /** Offer handlers marked `experimental` too. Off by default. */
  experimental?: boolean;
  /** What is being converted: one file (default) or an ordered image sequence. */
  kind?: 'file' | 'sequence';
}

const COST_RANK: Readonly<Record<HandlerCost, number>> = { trivial: 0, light: 1, heavy: 2 };

/**
 * For still images the targeted WASM codecs beat the browser canvas: MozJPEG and oxipng produce
 * smaller files, libwebp/libavif expose real quality controls, and only the codec path can carry
 * ICC and EXIF through. Speed differences at image sizes are negligible. Audio and video keep
 * the default order because WebCodecs is hardware-accelerated and orders of magnitude faster.
 */
const IMAGE_STRATEGY_ORDER: readonly HandlerStrategy[] = ['remux', 'wasm', 'native', 'ffmpeg'];

export function strategyOrderFor(category: MediaCategory | undefined): readonly HandlerStrategy[] {
  return category === 'image' ? IMAGE_STRATEGY_ORDER : STRATEGY_ORDER;
}

function byPreference(order: readonly HandlerStrategy[]) {
  return (a: HandlerManifest, b: HandlerManifest): number =>
    order.indexOf(a.strategy) - order.indexOf(b.strategy) ||
    COST_RANK[a.cost] - COST_RANK[b.cost] ||
    a.id.localeCompare(b.id);
}

/**
 * Whether a handler is on the table at all: its legal gate is open, it is not experimental (or
 * the switch is on), and it takes the kind of input being converted. Every planner entry point
 * funnels through here so the UI, the runner and the format map can never disagree.
 */
export function isOffered(manifest: HandlerManifest, options: PlannerOptions = {}): boolean {
  const gates = options.gates ?? LEGAL_GATES;
  if (!isGateOpen(manifest.legalGate, gates)) return false;
  if (manifest.experimental && !options.experimental) return false;
  return (manifest.accepts ?? 'file') === (options.kind ?? 'file');
}

/**
 * Pure and synchronous: every handler that could do the pair, best first.
 * Preference is by strategy (per media category), then cheapest, then id for stability.
 * Closed legal gates and switched-off experiments are filtered here so nothing downstream has
 * to know about them.
 */
export function planCandidates(
  registry: HandlerRegistry,
  pair: ConversionPair,
  options: PlannerOptions = {}
): HandlerManifest[] {
  const order = strategyOrderFor(formatForMime(pair.input)?.category);
  return registry
    .forPair(pair)
    .filter((m) => isOffered(m, options))
    .sort(byPreference(order));
}

/**
 * True when the pair is reachable only through experimental handlers, so the UI can label the
 * target as such. False when nothing offers it at all.
 */
export function isExperimentalPair(
  registry: HandlerRegistry,
  pair: ConversionPair,
  options: PlannerOptions = {}
): boolean {
  const candidates = planCandidates(registry, pair, { ...options, experimental: true });
  return candidates.length > 0 && candidates.every((m) => m.experimental === true);
}

/**
 * Cheap main-thread resolution: the candidates whose `probe` passes (or that have none).
 * The worker still runs the handler's definitive `isSupported` before converting, and the
 * runner falls through to the next candidate if that fails.
 */
export async function resolveCandidates(
  registry: HandlerRegistry,
  pair: ConversionPair,
  options: PlannerOptions = {}
): Promise<HandlerManifest[]> {
  const viable: HandlerManifest[] = [];
  for (const manifest of planCandidates(registry, pair, options)) {
    const passes = manifest.probe ? await manifest.probe(pair).catch(() => false) : true;
    if (passes) viable.push(manifest);
  }
  return viable;
}

/** What most people want from a given input, used to pre-select the target. */
const PREFERRED_TARGETS: Readonly<Record<string, readonly MimeType[]>> = {
  'image/heic': ['image/jpeg'],
  'image/heif': ['image/jpeg'],
  'image/tiff': ['image/png', 'image/jpeg'],
  'image/bmp': ['image/png'],
  'image/gif': ['image/png'],
  'image/x-icon': ['image/png'],
  'image/svg+xml': ['image/png'],
  'image/avif': ['image/jpeg'],
  'image/jpeg': ['image/webp'],
  'image/png': ['image/webp'],
  'image/webp': ['image/png'],
  'video/quicktime': ['video/mp4'],
  'video/x-matroska': ['video/mp4'],
  'video/webm': ['video/mp4'],
  'video/mp4': ['video/webm'],
  'audio/mpeg': ['audio/wav'],
  'audio/wav': ['audio/mpeg'],
  'audio/flac': ['audio/mpeg'],
  'audio/mp4': ['audio/mpeg'],
  'audio/aac': ['audio/mpeg'],
  'audio/ogg': ['audio/mpeg'],
  'audio/opus': ['audio/mpeg'],
  'audio/aiff': ['audio/mpeg'],
};

/** The target to pre-select for an input: a per-format preference, else the first valid one. */
export function preferredTarget(
  input: MimeType,
  targets: readonly MimeType[],
  kind: 'file' | 'sequence' = 'file'
): MimeType | null {
  // A sequence of images becomes a video; MP4 is what most people can play.
  if (kind === 'sequence')
    return targets.includes('video/mp4') ? 'video/mp4' : (targets[0] ?? null);
  for (const candidate of PREFERRED_TARGETS[input] ?? []) {
    if (targets.includes(candidate)) return candidate;
  }
  // Anything else in a category gets that category's mainstream format (legacy video → MP4).
  const category = formatForMime(input)?.category;
  const mainstream: MimeType | null =
    category === 'video' ? 'video/mp4' : category === 'audio' ? 'audio/mpeg' : null;
  if (mainstream && targets.includes(mainstream)) return mainstream;
  return targets[0] ?? null;
}

function targetRank(mime: MimeType, inputCategory: MediaCategory | undefined): [number, string] {
  const info = formatForMime(mime);
  // Targets in the input's own category first, then royalty-free ones, then alphabetical.
  const sameCategory = info?.category === inputCategory ? 0 : 1;
  return [sameCategory * 2 + (info?.royaltyFree ? 0 : 1), info?.label ?? mime];
}

/**
 * Every output reachable from an input across offered handlers. Same-category targets come
 * first, royalty-free ones before the rest (handoff §8 asks the UI to nudge toward them), then
 * alphabetical by label. Cross-category targets (a GIF that becomes a video, audio that becomes
 * a waveform picture) sit after them.
 */
export function validTargets(
  registry: HandlerRegistry,
  input: MimeType,
  options: PlannerOptions = {}
): MimeType[] {
  const targets = new Set<MimeType>();
  for (const manifest of registry.all()) {
    if (!manifest.inputs.includes(input) || !isOffered(manifest, options)) continue;
    for (const output of manifest.outputs) targets.add(output);
  }
  const category = formatForMime(input)?.category;
  return [...targets].sort((a, b) => {
    const [ra, la] = targetRank(a, category);
    const [rb, lb] = targetRank(b, category);
    return ra - rb || la.localeCompare(lb);
  });
}
