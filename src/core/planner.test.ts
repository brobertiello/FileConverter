import { describe, expect, it } from 'vitest';
import { HANDLER_MANIFESTS } from '../handlers';
import { planCandidates, resolveCandidates, validTargets } from './planner';
import { HandlerRegistry } from './registry';
import type { HandlerManifest, LegalGate } from './types';

type Overrides = Partial<HandlerManifest> & Pick<HandlerManifest, 'id' | 'strategy'>;

const fake = (overrides: Overrides): HandlerManifest => ({
  label: overrides.id,
  category: 'image',
  inputs: ['image/png'],
  outputs: ['image/jpeg'],
  cost: 'light',
  license: 'MIT',
  load: () => Promise.reject(new Error('handlers are never loaded in planner tests')),
  ...overrides,
});

const PNG_TO_JPEG = { input: 'image/png', output: 'image/jpeg' } as const;
const ALL_OPEN: Record<LegalGate, boolean> = {
  'hevc-encode': true,
  'aac-encode': true,
  'heic-encode': true,
};

describe('planCandidates', () => {
  it('orders remux > native > wasm > ffmpeg regardless of registration order', () => {
    const registry = new HandlerRegistry([
      fake({ id: 'ffmpeg', strategy: 'ffmpeg' }),
      fake({ id: 'wasm', strategy: 'wasm' }),
      fake({ id: 'native', strategy: 'native' }),
      fake({ id: 'remux', strategy: 'remux' }),
    ]);
    expect(planCandidates(registry, PNG_TO_JPEG).map((m) => m.id)).toEqual([
      'remux',
      'native',
      'wasm',
      'ffmpeg',
    ]);
  });

  it('prefers cheaper handlers within the same strategy, then id for stability', () => {
    const registry = new HandlerRegistry([
      fake({ id: 'b-heavy', strategy: 'wasm', cost: 'heavy' }),
      fake({ id: 'z-trivial', strategy: 'wasm', cost: 'trivial' }),
      fake({ id: 'a-heavy', strategy: 'wasm', cost: 'heavy' }),
    ]);
    expect(planCandidates(registry, PNG_TO_JPEG).map((m) => m.id)).toEqual([
      'z-trivial',
      'a-heavy',
      'b-heavy',
    ]);
  });

  it('only returns handlers that cover both the input and the output', () => {
    const registry = new HandlerRegistry([
      fake({ id: 'png-only', strategy: 'native', outputs: ['image/png'] }),
      fake({ id: 'jpeg-in', strategy: 'native', inputs: ['image/jpeg'] }),
      fake({ id: 'match', strategy: 'native' }),
    ]);
    expect(planCandidates(registry, PNG_TO_JPEG).map((m) => m.id)).toEqual(['match']);
  });

  it('drops handlers behind a closed legal gate without touching the others', () => {
    const registry = new HandlerRegistry([
      fake({ id: 'hevc', strategy: 'native', legalGate: 'hevc-encode' }),
      fake({ id: 'plain', strategy: 'wasm' }),
    ]);
    expect(
      planCandidates(registry, PNG_TO_JPEG, { gates: { ...ALL_OPEN, 'hevc-encode': false } }).map(
        (m) => m.id
      )
    ).toEqual(['plain']);
    expect(planCandidates(registry, PNG_TO_JPEG, { gates: ALL_OPEN }).map((m) => m.id)).toEqual([
      'hevc',
      'plain',
    ]);
  });
});

describe('resolveCandidates', () => {
  it('keeps handlers without a probe and drops those whose probe fails or throws', async () => {
    const registry = new HandlerRegistry([
      fake({ id: 'no-probe', strategy: 'ffmpeg' }),
      fake({ id: 'probe-ok', strategy: 'native', probe: () => Promise.resolve(true) }),
      fake({ id: 'probe-no', strategy: 'remux', probe: () => Promise.resolve(false) }),
      fake({
        id: 'probe-throws',
        strategy: 'wasm',
        probe: () => Promise.reject(new Error('boom')),
      }),
    ]);
    const viable = await resolveCandidates(registry, PNG_TO_JPEG);
    expect(viable.map((m) => m.id)).toEqual(['probe-ok', 'no-probe']);
  });
});

describe('validTargets', () => {
  it('lists royalty-free targets first, then alphabetically by label', () => {
    const registry = new HandlerRegistry([
      fake({ id: 'a', strategy: 'native', outputs: ['video/mp4', 'image/webp'] }),
      fake({ id: 'b', strategy: 'wasm', outputs: ['image/avif', 'image/webp'] }),
    ]);
    expect(validTargets(registry, 'image/png')).toEqual(['image/avif', 'image/webp', 'video/mp4']);
  });

  it('returns nothing for an input no handler accepts', () => {
    const registry = new HandlerRegistry([fake({ id: 'a', strategy: 'native' })]);
    expect(validTargets(registry, 'audio/wav')).toEqual([]);
  });

  it('hides targets that are only reachable through a closed gate', () => {
    const registry = new HandlerRegistry([
      fake({
        id: 'aac',
        strategy: 'native',
        inputs: ['audio/wav'],
        outputs: ['audio/mp4'],
        legalGate: 'aac-encode',
      }),
      fake({ id: 'opus', strategy: 'native', inputs: ['audio/wav'], outputs: ['audio/opus'] }),
    ]);
    expect(
      validTargets(registry, 'audio/wav', { gates: { ...ALL_OPEN, 'aac-encode': false } })
    ).toEqual(['audio/opus']);
  });
});

describe('the real handler list', () => {
  const registry = new HandlerRegistry(HANDLER_MANIFESTS);

  it('has unique ids', () => {
    const ids = HANDLER_MANIFESTS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('plans PNG → JPEG onto the native canvas handler', () => {
    expect(planCandidates(registry, PNG_TO_JPEG)[0]?.id).toBe('canvas-image');
  });
});
