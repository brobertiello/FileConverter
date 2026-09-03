import { motion } from 'motion/react';
import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useJobs } from '../store/jobs';
import { FormatMap } from './FormatMap';
import { countFormats } from './formatChips';
import { HELP } from './help';
import { InfoTip } from './InfoTip';
import { useIsPhone } from './useMediaQuery';

const COLLAPSED_KEY = 'convert.formats-collapsed';

/** Whether the map was folded away last time; a per-browser convenience, nothing more. */
function readCollapsed(): boolean {
  try {
    return globalThis.localStorage?.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCollapsed(collapsed: boolean): void {
  try {
    if (collapsed) globalThis.localStorage?.setItem(COLLAPSED_KEY, '1');
    else globalThis.localStorage?.removeItem(COLLAPSED_KEY);
  } catch {
    // storage blocked: the fold still works for this page load
  }
}

/**
 * The Formats section at the bottom of the page. On wide screens it folds open in place and,
 * while the page is empty, remembers whether it was left open. With files on the page it is
 * open only for the list it was opened on: adding or removing a file folds it again, and that
 * opening is not remembered. On phones the same header opens the map as a modal, since a wall
 * of chips below the fold reads badly on a small screen.
 */
export function FormatExplorer() {
  const experimental = useJobs((state) => state.settings.experimental);
  const jobCount = useJobs((state) => state.jobs.length);
  const phone = useIsPhone();
  const navigate = useNavigate();
  const [open, setOpen] = useState(() => !readCollapsed());
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const mapId = useId();
  const focused = jobCount > 0;
  const expanded = !phone && (focused ? openedAt === jobCount : open);
  const formatCount = countFormats(experimental);

  const toggle = () => {
    if (phone) {
      void navigate('/formats');
      return;
    }
    if (focused) {
      setOpenedAt(expanded ? null : jobCount);
      return;
    }
    setOpen((current) => {
      writeCollapsed(current);
      return !current;
    });
  };

  return (
    <section
      className="flex flex-col border-t border-slate-800/80 pt-5"
      data-testid="format-explorer"
      data-open={expanded ? 'true' : 'false'}
      aria-label="Formats"
    >
      <div className="flex min-h-6 items-center justify-between gap-x-3">
        <button
          type="button"
          className="group -ml-1 flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-0.5 text-left text-sm text-slate-300 transition hover:text-white focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none"
          data-testid="formats-toggle"
          aria-expanded={phone ? undefined : expanded}
          aria-controls={phone ? undefined : mapId}
          aria-haspopup={phone ? 'dialog' : undefined}
          onClick={toggle}
        >
          <motion.svg
            viewBox="0 0 20 20"
            className="size-4 shrink-0 text-slate-500 transition-colors group-hover:text-slate-300"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            animate={{ rotate: expanded ? 0 : -90 }}
            transition={{ duration: 0.2 }}
          >
            <path d="m5 7.5 5 5 5-5" />
          </motion.svg>
          <span>
            <span className="font-semibold text-white">Formats.</span>{' '}
            <span className="text-slate-400">
              {formatCount} formats
              {expanded ? '.' : `; ${phone ? 'tap' : 'open'} to see what each can become.`}
            </span>
          </span>
        </button>
        <InfoTip text={HELP.formats} label="About the format map" testId="info-formats" />
      </div>

      {/* Stays mounted at zero height when folded: unmounting after the animation would also
          remove the gap above it, a last-frame snap. */}
      {!phone && (
        <motion.div
          id={mapId}
          data-testid="formats-map"
          initial={false}
          animate={{ height: expanded ? 'auto' : 0, opacity: expanded ? 1 : 0 }}
          transition={{
            height: { duration: 0.28, ease: [0.22, 1, 0.36, 1] },
            opacity: { duration: 0.2 },
          }}
          className="overflow-hidden"
          aria-hidden={!expanded}
          inert={!expanded}
        >
          <div className="pt-3">
            <FormatMap />
          </div>
        </motion.div>
      )}
    </section>
  );
}
