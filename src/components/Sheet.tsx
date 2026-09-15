import { useEffect, useRef, type ReactNode } from 'react';

/**
 * A bottom sheet for phones and tablets: a native <dialog> in the top layer, so focus stays
 * inside, Esc closes, a tap on the backdrop closes, and assistive tech gets a real modal. The
 * page behind stops scrolling while it is open; only the sheet body scrolls. Open state is
 * owned by the caller.
 */
export function Sheet({
  open,
  label,
  onClose,
  children,
  testId,
}: {
  open: boolean;
  /** Accessible name of the sheet. */
  label: string;
  onClose: () => void;
  children: ReactNode;
  testId?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Start at the top of the content rather than on the first button (no ring on touch).
      dialog.querySelector<HTMLElement>('.sheet-body')?.focus();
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
      className="sheet"
      aria-label={label}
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
      <div className="sheet-panel flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border-t border-line bg-panel shadow-[0_-20px_40px_rgba(0,0,0,0.35)]">
        <div className="flex shrink-0 justify-center pt-2.5 pb-1" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-line" />
        </div>
        <div
          className="sheet-body relative flex min-h-0 flex-1 flex-col overflow-y-auto outline-none"
          tabIndex={-1}
        >
          {open && children}
        </div>
      </div>
    </dialog>
  );
}
