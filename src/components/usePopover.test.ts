import { describe, expect, it } from 'vitest';
import { placeBelow } from './usePopover';

const viewport = { width: 390, height: 800 };
const rect = (left: number, top: number, width = 16, height = 16): DOMRect =>
  ({ left, top, right: left + width, bottom: top + height, width, height }) as DOMRect;

describe('placeBelow', () => {
  it('hangs the bubble under the anchor, right-aligned when there is room', () => {
    const p = placeBelow(rect(300, 100), 272, 120, 'end', viewport);
    expect(p).toEqual({ width: 272, right: 390 - 316, top: 116 + 6 });
  });

  it('keeps an end-aligned bubble on screen when the anchor sits mid-screen', () => {
    // 272 wide from an anchor at x=180 would run to 452 on a 390 px phone.
    const p = placeBelow(rect(180, 100), 272, 120, 'end', viewport);
    expect(p.left).toBe(390 - 8 - 272);
    expect(p.left! + p.width).toBeLessThanOrEqual(390 - 8);
  });

  it('clamps a start-aligned bubble the same way', () => {
    const p = placeBelow(rect(300, 100), 320, 140, 'start', viewport);
    expect(p.left).toBe(390 - 8 - 320);
  });

  it('never exceeds the viewport width', () => {
    const p = placeBelow(rect(10, 100), 320, 140, 'start', { width: 320, height: 800 });
    expect(p.width).toBe(320 - 16);
    expect(p.left).toBe(8);
  });

  it('flips above the anchor when there is no room below', () => {
    const p = placeBelow(rect(300, 740), 272, 120, 'end', viewport);
    expect(p.top).toBeUndefined();
    expect(p.bottom).toBe(800 - 740 + 6);
  });
});
