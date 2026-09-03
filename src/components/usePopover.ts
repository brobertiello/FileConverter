import { useEffect, useState } from 'react';

/**
 * Placement and open/close state for a small bubble anchored below an element: the "i" tips and the converter hover cards. The
 * bubble is portalled into the nearest <dialog> (or the body) with fixed positioning, so neither
 * a card's clipped height nor a modal's top layer can hide it. Placement is computed when it
 * opens; scrolling, Escape and a click elsewhere close it.
 */

export interface Placement {
  width: number;
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

const GAP = 6;

export function placeBelow(
  anchor: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
  width: number,
  estimatedHeight: number,
  align: 'start' | 'end',
  viewport: { width: number; height: number } = {
    width: window.innerWidth,
    height: window.innerHeight,
  }
): Placement {
  const viewportWidth = viewport.width;
  const viewportHeight = viewport.height;
  const w = Math.min(width, viewportWidth - 16);
  const placement: Placement = { width: w };
  // Right-aligned under the anchor when that fits; otherwise slid left just enough to stay on
  // screen, which is what an anchor in the middle of a phone screen needs.
  if (align === 'end' && anchor.right - w >= 8) placement.right = viewportWidth - anchor.right;
  else placement.left = Math.max(8, Math.min(anchor.left, viewportWidth - 8 - w));
  if (anchor.bottom + GAP + estimatedHeight <= viewportHeight) placement.top = anchor.bottom + GAP;
  else placement.bottom = viewportHeight - anchor.top + GAP;
  return placement;
}

export function usePopover(width: number, estimatedHeight: number, align: 'start' | 'end') {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement>({ width });
  const [host, setHost] = useState<Element | null>(null);
  const [anchor, setAnchor] = useState<Element | null>(null);

  const show = (element: Element) => {
    setPlacement(placeBelow(element.getBoundingClientRect(), width, estimatedHeight, align));
    setHost(element.closest('dialog') ?? document.body);
    setAnchor(element);
    setOpen(true);
  };
  const hide = () => setOpen(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onScroll = () => setOpen(false);
    const onPointer = (event: PointerEvent) => {
      if (anchor && !anchor.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [open, anchor]);

  return { open, placement, host, show, hide };
}
