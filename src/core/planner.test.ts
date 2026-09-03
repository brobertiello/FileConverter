import { describe, expect, it } from 'vitest';
import { HANDLER_MANIFESTS } from '../handlers';
import { ALL_MANIFESTS } from '../handlers/main';
import {
  planCandidates,
  preferredTarget,
  resolveCandidates,
  strategyOrderFor,
  validTargets,
} from './planner';
import { HandlerRegistry } from './registry';
import type { HandlerManifest, LegalGate } from './types';

type Overrides = Partial<HandlerManifest> & Pick<HandlerManifest, 'id' | 'strategy'>;

const fake = (overrides: Overrides): HandlerManifest => ({
  label: overrides.id,
  category: 'audio',
  inputs: ['audio/wav'],
  outputs: ['audio/mpeg'],
  cost: 'light',
  license: 'MIT',
  load: () => Promise.reject(new Error('handlers are never loaded in planner tests')),
  ...overrides,
});

const WAV_TO_MP3 = { input: 'audio/wav', output: 'audio/mpeg' } as const;
const PNG_TO_JPEG = { input: 'image/png', output: 'image/jpeg' } as const;
const ALL_OPEN: Record<LegalGate, boolean> = {
  'hevc-encode': true,
  'aac-encode': true,
  'heic-encode': true,
};

describe('planCandidates', () => {
  it('orders remux > native > wasm > ffmpeg for audio and video, regardless of registration order', () => {
    const registry = new HandlerRegistry([
      fake({ id: 'ffmpeg', strategy: 'ffmpeg' }),
      fake({ id: 'wasm', strategy: 'wasm' }),
      fake({ id: 'native', strategy: 'native' }),
      fake({ id: 'remux', strategy: 'remux' }),
    ]);
    expect(planCandidates(registry, WAV_TO_MP3).map((m) => m.id)).toEqual([
      'remux',
      'native',
      'wasm',
      'ffmpeg',
    ]);
  });

  it('prefers targeted WASM codecs over the browser canvas for images', () => {
    const image = (overrides: Overrides) =>
      fake({ category: 'image', inputs: ['image/png'], outputs: ['image/jpeg'], ...overrides });
    const registry = new HandlerRegistry([
      image({ id: 'canvas', strategy: 'native', cost: 'trivial' }),
      image({ id: 'codecs', strategy: 'wasm' }),
      image({ id: 'ffmpeg', strategy: 'ffmpeg' }),
    ]);
    expect(planCandidates(registry, PNG_TO_JPEG).map((m) => m.id)).toEqual([
      'codecs',
      'canvas',
      'ffmpeg',
    ]);
    expect(strategyOrderFor('image')).toEqual(['remux', 'wasm', 'native', 'ffmpeg']);
    expect(strategyOrderFor('video')).toEqual(['remux', 'native', 'wasm', 'ffmpeg']);
  });

  it('prefers cheaper handlers within the same strategy, then id for stability', () => {
    const registry = new HandlerRegistry([
      fake({ id: 'b-heavy', strategy: 'wasm', cost: 'heavy' }),
      fake({ id: 'z-trivial', strategy: 'wasm', cost: 'trivial' }),
      fake({ id: 'a-heavy', strategy: 'wasm', cost: 'heavy' }),
    ]);
    expect(planCandidates(registry, WAV_TO_MP3).map((m) => m.id)).toEqual([
      'z-trivial',
      'a-heavy',
      'b-heavy',
    ]);
  });

  it('only returns handlers that cover both the input and the output', () => {
    const registry = new HandlerRegistry([
      fake({ id: 'wav-only', strategy: 'native', outputs: ['audio/wav'] }),
      fake({ id: 'mp3-in', strategy: 'native', inputs: ['audio/mpeg'] }),
      fake({ id: 'match', strategy: 'native' }),
    ]);
    expect(planCandidates(registry, WAV_TO_MP3).map((m) => m.id)).toEqual(['match']);
  });

  it('drops handlers behind a closed legal gate without touching the others', () => {
    const registry = new HandlerRegistry([
      fake({ id: 'aac', strategy: 'native', legalGate: 'aac-encode' }),
      fake({ id: 'plain', strategy: 'wasm' }),
    ]);
    expect(
      planCandidates(registry, WAV_TO_MP3, { gates: { ...ALL_OPEN, 'aac-encode': false } }).map(
        (m) => m.id
      )
    ).toEqual(['plain']);
    expect(planCandidates(registry, WAV_TO_MP3, { gates: ALL_OPEN }).map((m) => m.id)).toEqual([
      'aac',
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
    const viable = await resolveCandidates(registry, WAV_TO_MP3);
    expect(viable.map((m) => m.id)).toEqual(['probe-ok', 'no-probe']);
  });
});

describe('validTargets', () => {
  it('lists royalty-free targets first, then alphabetically by label', () => {
    const registry = new HandlerRegistry([
      fake({ id: 'a', strategy: 'native', outputs: ['video/mp4', 'image/webp'] }),
      fake({ id: 'b', strategy: 'wasm', outputs: ['image/avif', 'image/webp'] }),
    ]);
    expect(validTargets(registry, 'audio/wav')).toEqual(['image/avif', 'image/webp', 'video/mp4']);
  });

  it('returns nothing for an input no handler accepts', () => {
    const registry = new HandlerRegistry([fake({ id: 'a', strategy: 'native' })]);
    expect(validTargets(registry, 'image/png')).toEqual([]);
  });

  it('hides targets that are only reachable through a closed gate', () => {
    const registry = new HandlerRegistry([
      fake({ id: 'aac', strategy: 'native', outputs: ['audio/mp4'], legalGate: 'aac-encode' }),
      fake({ id: 'opus', strategy: 'native', outputs: ['audio/opus'] }),
    ]);
    expect(
      validTargets(registry, 'audio/wav', { gates: { ...ALL_OPEN, 'aac-encode': false } })
    ).toEqual(['audio/opus']);
  });
});

describe('the real handler lists', () => {
  const worker = new HandlerRegistry(HANDLER_MANIFESTS);
  const main = new HandlerRegistry(ALL_MANIFESTS);

  it('have unique ids and keep main-thread handlers out of the worker list', () => {
    const ids = ALL_MANIFESTS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(HANDLER_MANIFESTS.every((m) => m.runsOn !== 'main')).toBe(true);
  });

  it('plan PNG → JPEG onto the codec handler with the canvas as fallback', () => {
    expect(planCandidates(worker, PNG_TO_JPEG).map((m) => m.id)).toEqual([
      'image-codecs',
      'canvas-image',
    ]);
  });

  it('plan MOV → MP4 onto the remux handler first, then the WebCodecs transcode', () => {
    expect(
      planCandidates(worker, { input: 'video/quicktime', output: 'video/mp4' }).map((m) => m.id)
    ).toEqual(['mediabunny-remux', 'mediabunny-transcode']);
    expect(
      planCandidates(worker, { input: 'video/mp4', output: 'image/gif' }).map((m) => m.id)
    ).toEqual(['video-gif']);
    // Royalty-free targets first (alphabetical by label), then the rest; audio extraction included.
    expect(validTargets(main, 'video/mp4')).toEqual([
      'audio/aiff',
      'video/x-msvideo',
      'audio/flac',
      'image/gif',
      'video/x-matroska',
      'audio/mpeg',
      'audio/ogg',
      'audio/opus',
      'audio/wav',
      'video/webm',
      'audio/aac',
      'audio/mp4',
      'video/quicktime',
      'video/mp4',
    ]);
    // Legacy containers reach only the ffmpeg handler; MP4 → AVI is ffmpeg-only too.
    expect(
      planCandidates(main, { input: 'video/x-msvideo', output: 'video/mp4' }).map((m) => m.id)
    ).toEqual(['ffmpeg-wasm']);
    expect(
      planCandidates(main, { input: 'video/mp4', output: 'video/mp4' }).map((m) => m.id)
    ).toEqual(['mediabunny-remux', 'mediabunny-transcode', 'ffmpeg-wasm']);
    expect(
      planCandidates(worker, { input: 'video/mp4', output: 'audio/mpeg' }).map((m) => m.id)
    ).toEqual(['mediabunny-audio-remux', 'mediabunny-audio']);
    expect(preferredTarget('audio/wav', validTargets(main, 'audio/wav'))).toBe('audio/mpeg');
    expect(preferredTarget('video/x-msvideo', validTargets(main, 'video/x-msvideo'))).toBe(
      'video/mp4'
    );
    expect(preferredTarget('audio/x-ms-wma', validTargets(main, 'audio/x-ms-wma'))).toBe(
      'audio/mpeg'
    );
  });

  it('pre-select sensible targets', () => {
    expect(preferredTarget('video/quicktime', validTargets(main, 'video/quicktime'))).toBe(
      'video/mp4'
    );
    expect(preferredTarget('video/mp4', validTargets(main, 'video/mp4'))).toBe('video/webm');
    expect(preferredTarget('image/heic', validTargets(main, 'image/heic'))).toBe('image/jpeg');
    expect(preferredTarget('image/svg+xml', validTargets(main, 'image/svg+xml'))).toBe('image/png');
    expect(preferredTarget('audio/wav', [])).toBeNull();
  });

  it('offer every image target from a JPEG and only rasters from an SVG', () => {
    expect(validTargets(main, 'image/jpeg')).toEqual([
      'image/avif',
      'image/bmp',
      'image/gif',
      'image/x-icon',
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
    expect(validTargets(main, 'image/svg+xml')).toEqual(['image/jpeg', 'image/png', 'image/webp']);
    expect(planCandidates(main, { input: 'image/svg+xml', output: 'image/png' })[0]?.runsOn).toBe(
      'main'
    );
  });
});
