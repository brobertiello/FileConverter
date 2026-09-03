import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * A small "i" that explains the thing it sits next to. Opens on hover and on keyboard focus,
 * toggles on tap, closes on Escape, scroll or a click elsewhere. The bubble is rendered into
 * the nearest <dialog> (or the body) with fixed positioning, so neither a card's clipped
 * height nor a modal's top layer can hide it. The text is always in the accessibility tree
 * through aria-describedby, whether or not the bubble is showing.
 */

const WIDTH = 272;
const GAP = 6;
const ESTIMATED_HEIGHT = 120;

interface Placement {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

function place(anchor: DOMRect): Placement {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const placement: Placement = {};
  // Hang from the icon's right edge, leftwards, unless that would leave the viewport.
  if (anchor.right - WIDTH >= 8) placement.right = viewportWidth - anchor.right;
  else placement.left = Math.max(8, anchor.left);
  if (anchor.bottom + GAP + ESTIMATED_HEIGHT <= viewportHeight) placement.top = anchor.bottom + GAP;
  else placement.bottom = viewportHeight - anchor.top + GAP;
  return placement;
}

export function InfoTip({
  text,
  label = 'More about this',
  className = '',
  testId,
}: {
  /** The explanation. Keep it to two or three short sentences. */
  text: ReactNode;
  /** Accessible name of the icon. */
  label?: string;
  className?: string;
  testId?: string;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement>({});
  const [host, setHost] = useState<Element | null>(null);

  const show = () => {
    const el = button.current;
    if (!el) return;
    setPlacement(place(el.getBoundingClientRect()));
    setHost(el.closest('dialog') ?? document.body);
    setOpen(true);
  };
  const hide = () => setOpen(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide();
    };
    const onPointer = (event: PointerEvent) => {
      if (button.current && !button.current.contains(event.target as Node)) hide();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-slate-700 text-[0.6rem] leading-none font-semibold text-slate-500 transition hover:border-sky-400/60 hover:text-sky-300 focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none aria-expanded:border-sky-400/60 aria-expanded:text-sky-300 ${className}`}
        aria-label={label}
        aria-describedby={id}
        aria-expanded={open}
        data-testid={testId}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (open) hide();
          else show();
        }}
      >
        <span aria-hidden="true">i</span>
      </button>
      <span id={id} className="sr-only">
        {text}
      </span>
      {host &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                role="tooltip"
                data-testid={testId ? `${testId}-tooltip` : undefined}
                initial={{ opacity: 0, y: placement.top !== undefined ? -4 : 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: placement.top !== undefined ? -4 : 4 }}
                transition={{ duration: 0.14, ease: 'easeOut' }}
                className="pointer-events-none fixed z-50 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs leading-relaxed text-slate-200 shadow-xl shadow-black/40"
                style={{ width: WIDTH, maxWidth: 'calc(100vw - 1rem)', ...placement }}
              >
                {text}
              </motion.div>
            )}
          </AnimatePresence>,
          host
        )}
    </>
  );
}
