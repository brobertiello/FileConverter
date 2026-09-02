import { LEGAL_GATES, isGateOpen } from '../config/legal';
import { formatForMime } from './formats';
import type { HandlerRegistry } from './registry';
import {
  STRATEGY_ORDER,
  type ConversionPair,
  type HandlerCost,
  type HandlerManifest,
  type LegalGate,
  type MimeType,
} from './types';

export interface PlannerOptions {
  /** Override the legal gates (tests, or a future "advanced" toggle). */
  gates?: Readonly<Record<LegalGate, boolean>>;
}

const COST_RANK: Readonly<Record<HandlerCost, number>> = { trivial: 0, light: 1, heavy: 2 };

function byPreference(a: HandlerManifest, b: HandlerManifest): number {
  return (
    STRATEGY_ORDER.indexOf(a.strategy) - STRATEGY_ORDER.indexOf(b.strategy) ||
    COST_RANK[a.cost] - COST_RANK[b.cost] ||
    a.id.localeCompare(b.id)
  );
}

/**
 * Pure and synchronous: every handler that could do the pair, best first.
 * Preference order is remux > native > wasm > ffmpeg, then cheapest, then id for stability.
 * Closed legal gates are filtered here so nothing downstream has to know about them.
 */
export function planCandidates(
  registry: HandlerRegistry,
  pair: ConversionPair,
  options: PlannerOptions = {}
): HandlerManifest[] {
  const gates = options.gates ?? LEGAL_GATES;
  return registry
    .forPair(pair)
    .filter((m) => isGateOpen(m.legalGate, gates))
    .sort(byPreference);
}

/**
 * Cheap main-thread resolution: the first candidate whose `probe` passes (or that has none).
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

function targetRank(mime: MimeType): [number, string] {
  const info = formatForMime(mime);
  return [info?.royaltyFree ? 0 : 1, info?.label ?? mime];
}

/**
 * Every output reachable from an input across open-gated handlers. Royalty-free targets come
 * first (handoff §8 asks the UI to nudge toward them), then alphabetical by label.
 */
export function validTargets(
  registry: HandlerRegistry,
  input: MimeType,
  options: PlannerOptions = {}
): MimeType[] {
  const gates = options.gates ?? LEGAL_GATES;
  const targets = new Set<MimeType>();
  for (const manifest of registry.all()) {
    if (!manifest.inputs.includes(input) || !isGateOpen(manifest.legalGate, gates)) continue;
    for (const output of manifest.outputs) targets.add(output);
  }
  return [...targets].sort((a, b) => {
    const [ra, la] = targetRank(a);
    const [rb, lb] = targetRank(b);
    return ra - rb || la.localeCompare(lb);
  });
}
