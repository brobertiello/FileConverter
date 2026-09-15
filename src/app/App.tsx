import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Header } from '../components/Header';
import { HelpPanel } from '../components/HelpPanel';
import { Inspector } from '../components/Inspector';
import { Sheet } from '../components/Sheet';
import { Toasts } from '../components/Toasts';
import { helpDismissed, useHelp } from '../components/useHelp';
import { useIsWide } from '../components/useMediaQuery';
import { ConvertPage } from '../pages/ConvertPage';
import { useDevice } from '../store/device';
import { useJobs } from '../store/jobs';

const PAGE_TITLES: Record<string, string> = {
  '/': 'Convert — in-browser file converter',
  '/how-it-works': 'How it works — Convert',
  '/capabilities': 'This device — Convert',
  '/formats': 'Formats — Convert',
};

function usePageTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = PAGE_TITLES[pathname] ?? PAGE_TITLES['/']!;
  }, [pathname]);
}

/** The side panel with files on the page but none picked. */
function NothingSelected() {
  const count = useJobs((state) => state.jobs.length);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-8 text-center text-sm text-slate-500">
      <p className="font-semibold text-slate-300">
        {count === 1 ? 'One file' : `${count} files`} in the queue.
      </p>
      <p>Pick one to set its options and see what the result will keep.</p>
    </div>
  );
}

const fade = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.15 },
};

/**
 * The workbench: a header, the queue, and beside it a panel that is either the help (three
 * tabs, driven by the route so deep links and the back button work) or the inspector for the
 * selected file. Below the `lg` breakpoint the panel becomes two bottom sheets.
 */
export function App() {
  usePageTitle();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const help = useHelp();
  const wide = useIsWide();
  const selected = useJobs((state) =>
    state.selectedId ? (state.jobs.find((job) => job.id === state.selectedId) ?? null) : null
  );
  const jobCount = useJobs((state) => state.jobs.length);
  const select = useJobs((state) => state.select);

  // The help opens with the page until it has been closed once. Only where there is room for
  // it beside the queue: on a phone it would cover the drop zone.
  useEffect(() => {
    if (wide && pathname === '/' && !helpDismissed()) {
      void navigate('/how-it-works', { replace: true });
    }
    // Once, on load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The memory meter samples for as long as the page lives; it stops itself where unsupported.
  useEffect(() => useDevice.getState().watchMemory(), []);

  const panel = help.tab ? 'help' : selected ? 'inspector' : jobCount > 0 ? 'empty' : null;

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-dvh flex-col lg:h-dvh">
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <Header />
        <div className="flex min-h-0 flex-1">
          {/*
            Scroll containers are `relative` so absolutely positioned helpers inside them (the
            screen-reader text behind an "i", say) belong to the container and scroll with it,
            rather than escaping to the page and giving the document a few pixels of overflow.
          */}
          <main
            id="main"
            tabIndex={-1}
            className="relative flex min-h-0 min-w-0 flex-1 flex-col outline-none lg:overflow-y-auto"
          >
            <Routes>
              <Route path="/about" element={<Navigate to="/how-it-works" replace />} />
              <Route path="*" element={<ConvertPage />} />
            </Routes>
          </main>

          <AnimatePresence initial={false}>
            {wide && panel && (
              <motion.aside
                key="panel"
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: 'auto', opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={{
                  width: { duration: 0.28, ease: [0.22, 1, 0.36, 1] },
                  opacity: { duration: 0.2 },
                }}
                className="flex shrink-0 overflow-hidden border-l border-line bg-panel"
                aria-label={panel === 'help' ? 'Help' : 'Selected file'}
                data-testid="side-panel"
                data-panel={panel}
              >
                <div className="flex w-[24rem] min-w-[24rem] flex-col xl:w-[25rem] xl:min-w-[25rem]">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={panel === 'inspector' && selected ? `inspector-${selected.id}` : panel}
                      {...fade}
                      className="flex min-h-0 flex-1 flex-col"
                    >
                      {panel === 'help' && help.tab && (
                        <HelpPanel tab={help.tab} onTab={help.open} onClose={help.close} />
                      )}
                      {panel === 'inspector' && selected && (
                        <div className="relative min-h-0 flex-1 overflow-y-auto">
                          <Inspector job={selected} />
                        </div>
                      )}
                      {panel === 'empty' && <NothingSelected />}
                    </motion.div>
                  </AnimatePresence>
                </div>
              </motion.aside>
            )}
          </AnimatePresence>
        </div>

        {!wide && (
          <>
            <Sheet open={help.tab !== null} label="Help" onClose={help.close} testId="help-sheet">
              {help.tab && <HelpPanel tab={help.tab} onTab={help.open} onClose={help.close} />}
            </Sheet>
            <Sheet
              open={selected !== null}
              label="Selected file"
              onClose={() => select(null)}
              testId="inspector-sheet"
            >
              {selected && <Inspector job={selected} onClose={() => select(null)} />}
            </Sheet>
          </>
        )}

        <Toasts />
      </div>
    </MotionConfig>
  );
}
