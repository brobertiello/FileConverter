import { useEffect, useId, useRef, type ReactNode } from 'react';

/**
 * A native <dialog> in the top layer: focus stays inside, Esc closes, the backdrop click closes,
 * and assistive tech gets a real modal. The page behind stops scrolling while it is open; the
 * panel scrolls on its own. Open state is owned by the caller (the route, in this app).
 */
export function Modal({
  open,
  title,
  lead,
  onClose,
  children,
  testId,
}: {
  open: boolean;
  title: string;
  lead?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  testId?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Start at the top of the content rather than on the close button (no ring on touch).
      dialog.querySelector<HTMLElement>('.modal-body')?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = previous;
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={titleId}
      data-testid={testId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-panel modal-surface flex max-h-[min(88vh,56rem)] w-[min(100vw-1.5rem,48rem)] flex-col overflow-hidden rounded-2xl border border-slate-800/80">
        <header className="flex items-start justify-between gap-4 border-b border-slate-800/80 px-5 py-4 sm:px-6">
          <div className="flex flex-col gap-1">
            <h2 id={titleId} className="text-xl font-semibold tracking-tight text-white">
              {title}
            </h2>
            {lead && <p className="text-sm text-slate-400">{lead}</p>}
          </div>
          <button
            type="button"
            className="btn-icon -mt-1 -mr-2 shrink-0"
            onClick={onClose}
            aria-label={`Close ${title.toLowerCase()}`}
            data-testid="modal-close"
          >
            <svg
              viewBox="0 0 20 20"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path strokeLinecap="round" d="m5 5 10 10M15 5 5 15" />
            </svg>
          </button>
        </header>
        <div className="modal-body overflow-y-auto px-5 py-5 outline-none sm:px-6" tabIndex={-1}>
          {open && children}
        </div>
      </div>
    </dialog>
  );
}
