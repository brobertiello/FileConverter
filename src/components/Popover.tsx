import { AnimatePresence, motion } from 'motion/react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Placement } from './usePopover';

/**
 * The bubble itself: portalled into the nearest <dialog> (or the body) with fixed positioning,
 * so neither a card's clipped height nor a modal's top layer can hide it. State and placement
 * come from `usePopover`.
 */
export function Popover({
  open,
  placement,
  host,
  children,
  role = 'tooltip',
  testId,
  className = '',
}: {
  open: boolean;
  placement: Placement;
  host: Element | null;
  children: ReactNode;
  role?: string;
  testId?: string | undefined;
  className?: string;
}) {
  if (!host) return null;
  const { width, ...offsets } = placement;
  const fromAbove = placement.top !== undefined;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          role={role}
          data-testid={testId}
          initial={{ opacity: 0, y: fromAbove ? -4 : 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: fromAbove ? -4 : 4 }}
          transition={{ duration: 0.14, ease: 'easeOut' }}
          className={`pointer-events-none fixed z-50 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs leading-relaxed text-slate-200 shadow-xl shadow-black/40 ${className}`}
          style={{ width, maxWidth: 'calc(100vw - 1rem)', ...offsets }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    host
  );
}
