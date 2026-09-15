import { AnimatePresence, motion } from 'motion/react';
import { useJobs } from '../store/jobs';

/**
 * One-line notices (a skipped Live Photo sidecar, a clipboard that held no media, a new
 * version ready) as small cards over the page: bottom right on wide screens, under the header
 * on phones. They stay until dismissed, since some of them say what was not converted.
 */
export function Toasts() {
  const notices = useJobs((state) => state.notices);
  const dismiss = useJobs((state) => state.dismissNotice);
  return (
    <div
      className="pointer-events-none fixed inset-x-3 top-16 z-40 flex flex-col gap-2 sm:inset-x-auto sm:top-auto sm:right-5 sm:bottom-5 sm:w-[24rem]"
      aria-live="polite"
    >
      <AnimatePresence initial={false}>
        {notices.map((notice) => (
          <motion.p
            key={notice.id}
            role="status"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-line bg-panel px-3.5 py-3 text-sm text-slate-200 shadow-xl shadow-black/40"
            data-testid="notice"
          >
            <svg
              viewBox="0 0 24 24"
              className="mt-0.5 size-4 shrink-0 text-amber-300"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
            </svg>
            <span className="min-w-0 flex-1">{notice.text}</span>
            <button
              type="button"
              className="shrink-0 rounded-md px-1 text-xs font-semibold text-slate-400 transition hover:text-white focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none"
              onClick={() => dismiss(notice.id)}
            >
              Dismiss
            </button>
          </motion.p>
        ))}
      </AnimatePresence>
    </div>
  );
}
