import { motion } from 'motion/react';
import { formatBytes } from '../core/errors';
import { describeMemory, memoryTone, type MemoryTone } from '../core/memory';
import { useDevice } from '../store/device';
import { HELP } from './help';
import { PropertyGlyph } from './icons';
import { InfoTip } from './InfoTip';

const TONE: Record<MemoryTone, { text: string; bar: string }> = {
  calm: { text: 'text-slate-300', bar: 'bg-sky-400' },
  warm: { text: 'text-amber-300', bar: 'bg-amber-400' },
  hot: { text: 'text-rose-300', bar: 'bg-rose-400' },
};

/**
 * What this tab is using right now, with a bar against what the browser allows it. Only where
 * the browser reports memory at all (Chromium); elsewhere it renders nothing.
 */
export function MemoryMeter({
  className = 'inline-flex',
}: {
  /** Carries the display utility too, so a caller can hide the meter below a breakpoint. */
  className?: string;
}) {
  const memory = useDevice((state) => state.memory);
  if (!memory) return null;
  const tone = TONE[memoryTone(memory)];
  const ratio = memory.limit ? Math.min(1, memory.bytes / memory.limit) : null;
  const description = describeMemory(memory);
  return (
    <span
      className={`items-center gap-1.5 text-xs ${className}`}
      title={description}
      data-testid="memory-meter"
      data-scope={memory.scope}
    >
      <PropertyGlyph icon="memory" className="size-3.5 shrink-0" toned />
      <span className={`font-semibold tabular-nums ${tone.text}`}>{formatBytes(memory.bytes)}</span>
      {ratio !== null && (
        <span className="h-1 w-10 overflow-hidden rounded-full bg-line" aria-hidden="true">
          <motion.span
            className={`block h-full rounded-full ${tone.bar}`}
            initial={false}
            animate={{ width: `${ratio * 100}%` }}
            transition={{ duration: 0.4, ease: 'easeOut' }}
          />
        </span>
      )}
      <span className="sr-only">{description}</span>
      <InfoTip text={HELP.memory} label="About the memory readout" testId="info-memory" />
    </span>
  );
}
