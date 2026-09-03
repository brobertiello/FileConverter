import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * A button that asks twice, in place. The first press only arms it: it turns red and its text
 * changes to the question; the second press runs the action. A press anywhere else, Escape, or
 * moving focus away disarms it again. No dialog, nothing to dismiss.
 */
export function ConfirmButton({
  onConfirm,
  className,
  armedClassName,
  label,
  armedLabel,
  title,
  armedTitle,
  children,
  armedChildren,
  testId,
}: {
  onConfirm: () => void;
  /** Classes of the resting button. */
  className: string;
  /** Classes of the armed (red) button. */
  armedClassName: string;
  /** Accessible names for the two states; visible content is in the children. */
  label?: string;
  armedLabel?: string;
  title?: string;
  armedTitle?: string;
  children: ReactNode;
  armedChildren: ReactNode;
  testId?: string;
}) {
  const [armed, setArmed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!armed) return undefined;
    const onPointer = (event: PointerEvent) => {
      if (button.current && !button.current.contains(event.target as Node)) setArmed(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setArmed(false);
    };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [armed]);

  return (
    <button
      ref={button}
      type="button"
      className={armed ? armedClassName : className}
      aria-label={armed ? armedLabel : label}
      title={armed ? armedTitle : title}
      data-testid={testId}
      data-armed={armed ? 'true' : 'false'}
      onBlur={() => setArmed(false)}
      onClick={() => {
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        onConfirm();
      }}
    >
      {armed ? armedChildren : children}
    </button>
  );
}
