import { motion } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Animates its height to follow its content. Anything that grows or shrinks inside (a drawer
 * that gains rows, a tab panel that changes, a result block that appears) eases into place
 * instead of snapping. The first measurement is applied without animation.
 */
export function AutoHeight({
  children,
  className = '',
  duration = 0.26,
}: {
  children: ReactNode;
  className?: string;
  duration?: number;
}) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | 'auto'>('auto');

  useEffect(() => {
    const element = inner.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.height;
      if (next !== undefined) setHeight(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <motion.div
      className={`overflow-hidden ${className}`}
      initial={false}
      animate={{ height }}
      transition={{ duration, ease: [0.22, 1, 0.36, 1] }}
    >
      <div ref={inner}>{children}</div>
    </motion.div>
  );
}
