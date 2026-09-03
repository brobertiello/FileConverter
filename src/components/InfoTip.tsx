import { useId, useRef, type ReactNode } from 'react';
import { Popover } from './Popover';
import { usePopover } from './usePopover';

/**
 * A small "i" that explains the thing it sits next to. Opens on mouse hover and on keyboard
 * focus, toggles on tap or click, closes on Escape, scroll or a press elsewhere. The text is always in the
 * accessibility tree through aria-describedby, whether or not the bubble is showing.
 */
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
  testId?: string | undefined;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const popover = usePopover(272, 120, 'end');
  const show = () => {
    if (button.current) popover.show(button.current);
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-slate-700 text-[0.6rem] leading-none font-semibold text-slate-500 transition hover:border-sky-400/60 hover:text-sky-300 focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none aria-expanded:border-sky-400/60 aria-expanded:text-sky-300 ${className}`}
        aria-label={label}
        aria-describedby={id}
        aria-expanded={popover.open}
        data-testid={testId}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') show();
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') popover.hide();
        }}
        onFocus={() => {
          // Keyboard focus opens the tip; the focus a tap or a click gives a button does not,
          // or a tap would open it and then toggle it straight back off.
          if (button.current?.matches(':focus-visible')) show();
        }}
        onBlur={popover.hide}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (popover.open) popover.hide();
          else show();
        }}
      >
        <span aria-hidden="true">i</span>
      </button>
      <span id={id} className="sr-only">
        {text}
      </span>
      <Popover
        open={popover.open}
        placement={popover.placement}
        host={popover.host}
        testId={testId ? `${testId}-tooltip` : undefined}
      >
        {text}
      </Popover>
    </>
  );
}
