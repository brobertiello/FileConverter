import { AnimatePresence, motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { useJobs } from '../store/jobs';
import { HELP } from './help';
import { InfoTip } from './InfoTip';
import { useIsPhone } from './useMediaQuery';

/**
 * The page footer: the credit, the version, and, on phones with files on the page, a small
 * "Formats" control that takes over from the section at the page bottom and opens the Formats
 * modal. Wide screens keep the section itself, folded, so nothing shows here.
 */
export function Footer() {
  const focused = useJobs((state) => state.jobs.length > 0);
  const phone = useIsPhone();
  const navigate = useNavigate();

  return (
    <footer className="border-t border-slate-800/80">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-4 text-xs text-slate-500 sm:px-6">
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
          {focused && phone && (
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
                aria-haspopup="dialog"
                onClick={() => void navigate('/formats')}
              >
                <svg
                  viewBox="0 0 20 20"
                  className="size-3.5 shrink-0 text-slate-500 transition-colors group-hover:text-slate-300"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m5 12.5 5-5 5 5" />
                </svg>
                Formats
              </button>
              <InfoTip
                text={HELP.formatsBrief}
                label="About formats"
                testId="info-formats-footer"
              />
            </motion.span>
          )}
        </AnimatePresence>
        <p>Free software · AGPL-3.0 · v{__APP_VERSION__}</p>
      </div>
    </footer>
  );
}
