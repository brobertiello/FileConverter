import { describe, expect, it } from 'vitest';
import { formatClock } from '../../../core/time';
import { sampleTimes, sheetGrid } from './frames';

describe('contact sheet geometry', () => {
  it('lays a grid out by columns, capped at the frame count', () => {
    expect(sheetGrid('grid', 12, 4)).toEqual({ columns: 4, rows: 3 });
    expect(sheetGrid('grid', 5, 4)).toEqual({ columns: 4, rows: 2 });
    expect(sheetGrid('grid', 3, 8)).toEqual({ columns: 3, rows: 1 });
    expect(sheetGrid('row', 6, 4)).toEqual({ columns: 6, rows: 1 });
    expect(sheetGrid('column', 6, 4)).toEqual({ columns: 1, rows: 6 });
  });

  it('samples evenly, away from the very first and last frame', () => {
    expect(sampleTimes(10, 4)).toEqual([1.25, 3.75, 6.25, 8.75]);
    expect(sampleTimes(2, 1)).toEqual([1]);
  });

  it('prints clock times with tenths', () => {
    expect(formatClock(0)).toBe('0:00.0');
    expect(formatClock(65.47)).toBe('1:05.4');
    expect(formatClock(-1)).toBe('0:00.0');
  });
});
