import { describe, expect, it } from 'vitest';
import {
  PAGE_SAMPLE_FRESH_MS,
  combineSamples,
  describeMemory,
  memoryTone,
  type MemorySample,
} from './memory';

const GB = 1024 ** 3;
const sample = (over: Partial<MemorySample>): MemorySample => ({
  bytes: 1.2 * GB,
  scope: 'page',
  limit: 4 * GB,
  at: 1000,
  ...over,
});

describe('memory readings', () => {
  it('shows the page-wide reading while fresh, never below the heap', () => {
    const page = sample({ bytes: 1.2 * GB, at: 1000 });
    const heap = sample({ bytes: 0.4 * GB, scope: 'heap', at: 2000 });
    expect(combineSamples(page, heap, 2000)).toMatchObject({ bytes: 1.2 * GB, scope: 'page' });
    const spike = sample({ bytes: 2 * GB, scope: 'heap', at: 2000 });
    expect(combineSamples(page, spike, 2000)).toMatchObject({ bytes: 2 * GB, scope: 'page' });
    expect(combineSamples(page, heap, 1000 + PAGE_SAMPLE_FRESH_MS + 1)).toBe(heap);
    expect(combineSamples(null, heap, 2000)).toBe(heap);
    expect(combineSamples(page, null, 2000)).toBe(page);
    expect(combineSamples(null, null, 2000)).toBeNull();
  });

  it('tones by the share of what the tab may use', () => {
    expect(memoryTone(sample({ bytes: 1 * GB }))).toBe('calm');
    expect(memoryTone(sample({ bytes: 2.5 * GB }))).toBe('warm');
    expect(memoryTone(sample({ bytes: 3.5 * GB }))).toBe('hot');
    expect(memoryTone(sample({ bytes: 3.5 * GB, limit: null }))).toBe('calm');
  });

  it('describes a reading in one line', () => {
    expect(describeMemory(sample({}))).toBe(
      '1.2 GB in use by this tab, converters included · up to 4.0 GB allowed'
    );
    expect(describeMemory(sample({ scope: 'heap', limit: null, bytes: 300 * 1024 ** 2 }))).toBe(
      '300 MB in use by this tab’s scripts'
    );
  });
});
