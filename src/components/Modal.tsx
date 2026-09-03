import { useEffect, useId, useRef, type ReactNode } from 'react';
import { InfoTip } from './InfoTip';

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

  // Lock the page behind. `overflow: hidden` on the root is enough on desktop; iOS Safari keeps
  // scrolling through it, so the body is also pinned in place and put back on close.
  useEffect(() => {
    if (!open) return undefined;
    const root = document.documentElement;
    const body = document.body;
    const scrollY = window.scrollY;
    const previous = {
      overflow: root.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
    };
    root.style.overflow = 'hidden';
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    return () => {
      root.style.overflow = previous.overflow;
      body.style.position = previous.position;
      body.style.top = previous.top;
      body.style.left = previous.left;
      body.style.right = previous.right;
      body.style.width = previous.width;
      window.scrollTo(0, scrollY);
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
      <div className="modal-panel modal-surface flex max-h-[min(88dvh,56rem)] w-[min(100vw-1.5rem,48rem)] flex-col overflow-hidden rounded-2xl border border-slate-800/80">
        <header className="flex items-start justify-between gap-4 border-b border-slate-800/80 px-5 py-4 sm:px-6">
          <div className="flex min-w-0 flex-col gap-1">
            <h2
              id={titleId}
              className="flex items-center gap-2 text-xl font-semibold tracking-tight text-white"
            >
              {title}
              {/* On phones the lead lives behind an "i" so the header stays one line. */}
              {lead && (
                <InfoTip
                  text={lead}
                  label={`About ${title.toLowerCase()}`}
                  className="sm:hidden"
                  testId={testId ? `${testId}-lead` : undefined}
                />
              )}
            </h2>
            {lead && <p className="hidden text-sm text-slate-400 sm:block">{lead}</p>}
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
