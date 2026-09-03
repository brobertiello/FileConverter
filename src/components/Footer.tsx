import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useJobs } from '../store/jobs';
import { FormatMap } from './FormatMap';
import { HELP } from './help';
import { InfoTip } from './InfoTip';
import { useIsPhone } from './useMediaQuery';

/**
 * The page footer: the credit, the version, and, once files are on the page, a small "Formats"
 * control that takes over from the section at the page bottom. On phones it opens the Formats
 * modal; on wide screens it unfolds the map right above the footer row, so the map stays a
 * fold rather than a dialog where there is room for it.
 */
export function Footer() {
  const jobCount = useJobs((state) => state.jobs.length);
  const focused = jobCount > 0;
  const phone = useIsPhone();
  const navigate = useNavigate();
  // The map is open only for the list it was opened on: adding or removing a file folds it,
  // since the files are the point and the map should only stay up while it is being looked at.
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const expanded = focused && !phone && openedAt === jobCount;

  const toggle = () => {
    if (phone) {
      void navigate('/formats');
      return;
    }
    setOpenedAt(expanded ? null : jobCount);
  };

  return (
    <footer className="border-t border-slate-800/80">
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <motion.div
          initial={false}
          animate={{ height: expanded ? 'auto' : 0, opacity: expanded ? 1 : 0 }}
          transition={{
            height: { duration: 0.28, ease: [0.22, 1, 0.36, 1] },
            opacity: { duration: 0.2 },
          }}
          className="overflow-hidden"
          aria-hidden={!expanded}
          inert={!expanded}
          data-testid="footer-formats-map"
        >
          <div className="border-b border-slate-800/80 py-5">
            {focused && !phone && <FormatMap />}
          </div>
        </motion.div>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-4 text-xs text-slate-500">
          <p data-testid="footer-credit">
            Developed by{' '}
            <a
              href="https://brobertiello.com"
              className="font-medium text-slate-300 transition hover:text-white"
            >
              Brandon Robertiello
            </a>
          </p>
          <AnimatePresence initial={false}>
            {focused && (
              <motion.span
                key="formats"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="inline-flex items-center gap-1.5"
              >
                <button
                  type="button"
                  className="group inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs font-medium text-slate-300 transition hover:text-white focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none"
                  data-testid="footer-formats"
                  aria-expanded={phone ? undefined : expanded}
                  aria-haspopup={phone ? 'dialog' : undefined}
                  onClick={toggle}
                >
                  <motion.svg
                    viewBox="0 0 20 20"
                    className="size-3.5 shrink-0 text-slate-500 transition-colors group-hover:text-slate-300"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    animate={{ rotate: expanded ? 0 : 180 }}
                    transition={{ duration: 0.2 }}
                  >
                    <path d="m5 7.5 5 5 5-5" />
                  </motion.svg>
                  Formats
                </button>
                <InfoTip
                  text={HELP.formats}
                  label="About the format map"
                  testId="info-formats-footer"
                />
              </motion.span>
            )}
          </AnimatePresence>
          <p>Free software · AGPL-3.0 · v{__APP_VERSION__}</p>
        </div>
      </div>
    </footer>
  );
}
