import { AnimatePresence, motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { AutoHeight } from '../components/AutoHeight';
import { Brand } from '../components/Brand';
import { DropZone } from '../components/DropZone';
import { ExperimentalSwitch } from '../components/ExperimentalSwitch';
import { FormatExplorer } from '../components/FormatExplorer';
import { PropertyGlyph } from '../components/icons';
import { JobList } from '../components/JobList';
import { useIsPhone } from '../components/useMediaQuery';
import { useJobs } from '../store/jobs';

const settle = { duration: 0.3, ease: [0.22, 1, 0.36, 1] as const };
const fade = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.15 },
};

/** The two links and the experimental switch. Icon-only once the page is focused. */
function Tools({ compact }: { compact: boolean }) {
  const textClass = compact ? 'sr-only' : '';
  const linkClass = compact ? 'btn-outline size-9 p-0' : 'btn-outline max-sm:px-2';
  return (
    <div className={`flex flex-wrap items-center gap-2 ${compact ? 'shrink-0' : ''}`}>
      <Link
        to="/how-it-works"
        className={linkClass}
        data-testid="open-how-it-works"
        title="How it works"
      >
        <PropertyGlyph icon="route" className="size-4" toned />
        <span className={textClass}>How it works</span>
      </Link>
      <Link
        to="/capabilities"
        className={linkClass}
        data-testid="open-capabilities"
        title="Capabilities"
      >
        <PropertyGlyph icon="cpu" className="size-4" toned />
        <span className={textClass}>Capabilities</span>
      </Link>
      <ExperimentalSwitch className={compact ? '' : 'ml-auto'} hideLabel={compact} />
    </div>
  );
}

/**
 * The introduction. Full while the page is empty; once a file is on the page it shrinks to one
 * row (title and tools) so the files take the room. The two states crossfade inside an
 * animated height.
 */
function Hero({ compact }: { compact: boolean }) {
  return (
    <AutoHeight>
      <AnimatePresence mode="wait" initial={false}>
        {compact ? (
          <motion.section
            key="compact"
            {...fade}
            className="flex items-center gap-3"
            data-testid="hero"
            data-compact="true"
          >
            <Brand className="size-7 shrink-0" />
            <h1 className="min-w-0 flex-1 truncate text-xl font-semibold tracking-tight sm:text-2xl">
              <span className="sm:hidden">
                Convert files<span className="text-slate-500">…</span>
              </span>
              <span className="hidden sm:inline">
                Convert files{' '}
                <strong className="font-extrabold text-white">without uploading</strong> them.
              </span>
            </h1>
            <Tools compact />
          </motion.section>
        ) : (
          <motion.section
            key="full"
            {...fade}
            className="flex flex-col gap-4"
            data-testid="hero"
            data-compact="false"
          >
            <div className="flex items-center gap-3">
              <Brand className="size-8 shrink-0 sm:size-9" />
              <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                Convert files{' '}
                <strong className="font-extrabold text-white">without uploading</strong> them.
              </h1>
            </div>
            <p className="max-w-2xl text-balance text-slate-400">
              Images, audio and video, converted by your own browser. Nothing leaves your device.
            </p>
            <Tools compact={false} />
          </motion.section>
        )}
      </AnimatePresence>
    </AutoHeight>
  );
}

/**
 * Three bands: the introduction at the top, the drop zone and the files in the middle, and the
 * format map pinned to the bottom. Empty, the drop zone is centred in whatever height the
 * viewport spares. With files on the page the introduction and the drop zone shrink and move up
 * under the title, the map folds (on phones it leaves for the footer), and the files become the
 * focal point below; an empty list brings everything back.
 */
export function ConvertPage() {
  const compact = useJobs((state) => state.jobs.length > 0);
  const phone = useIsPhone();
  return (
    <>
      <Hero compact={compact} />
      <div
        className={`flex flex-1 flex-col justify-center ${compact ? 'gap-4' : 'gap-8'}`}
        data-testid="work-area"
      >
        <motion.div layout="position" transition={settle}>
          <DropZone compact={compact} />
        </motion.div>
        <motion.div layout="position" transition={settle} className="empty:hidden">
          <JobList />
        </motion.div>
      </div>
      {/* On phones the map moves to the footer once files are on the page; on wide screens the
          section stays and folds. */}
      <AnimatePresence initial={false}>
        {!(compact && phone) && (
          <motion.div
            key="formats"
            className="mt-auto overflow-hidden"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{
              height: { duration: 0.28, ease: [0.22, 1, 0.36, 1] },
              opacity: { duration: 0.2 },
            }}
          >
            <FormatExplorer />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
