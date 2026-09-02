import { describe, expect, it } from 'vitest';
import { fitDimensions, fitInSquare } from './resize';

describe('fitDimensions', () => {
  it('returns the source size when no resize is requested', () => {
    expect(fitDimensions(4000, 3000, undefined)).toEqual({ width: 4000, height: 3000 });
  });

  it('shrinks to fit maxWidth while keeping the aspect ratio', () => {
    expect(fitDimensions(4000, 3000, { maxWidth: 1000 })).toEqual({ width: 1000, height: 750 });
  });

  it('uses the tighter of maxWidth and maxHeight', () => {
    expect(fitDimensions(4000, 3000, { maxWidth: 2000, maxHeight: 600 })).toEqual({
      width: 800,
      height: 600,
    });
  });

  it('applies scale before the max constraints', () => {
    expect(fitDimensions(4000, 3000, { scale: 0.5, maxWidth: 1000 })).toEqual({
      width: 1000,
      height: 750,
    });
    expect(fitDimensions(4000, 3000, { scale: 0.1 })).toEqual({ width: 400, height: 300 });
  });

  it('never enlarges and never returns less than one pixel', () => {
    expect(fitDimensions(100, 50, { maxWidth: 1000 })).toEqual({ width: 100, height: 50 });
    expect(fitDimensions(3, 1, { scale: 0.01 })).toEqual({ width: 1, height: 1 });
  });
});

describe('fitInSquare', () => {
  it('fits the longest side to the box, enlarging when needed', () => {
    expect(fitInSquare(400, 200, 100)).toEqual({ width: 100, height: 50 });
    expect(fitInSquare(10, 20, 64)).toEqual({ width: 32, height: 64 });
  });
});
