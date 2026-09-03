import { MotionConfig } from 'motion/react';
import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { FormatMap } from '../components/FormatMap';
import { Modal } from '../components/Modal';
import { CapabilitiesPage } from '../pages/CapabilitiesPage';
import { ConvertPage } from '../pages/ConvertPage';
import { HowItWorksPage } from '../pages/HowItWorksPage';

const PAGE_TITLES: Record<string, string> = {
  '/': 'Convert — in-browser file converter',
  '/how-it-works': 'How it works — Convert',
  '/capabilities': 'Capabilities — Convert',
  '/formats': 'Formats — Convert',
};

function usePageTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = PAGE_TITLES[pathname] ?? PAGE_TITLES['/']!;
  }, [pathname]);
}

/**
 * One page. "How it works" and "Capabilities" are modals over it, driven by the route so deep
 * links, the back button and the PWA start page all keep working; closing returns to "/".
 */
export function App() {
  usePageTitle();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const close = () => navigate('/');

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col">
        <a href="#main" className="skip-link">
          Skip to content
        </a>

        <main
          id="main"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-10 outline-none sm:px-6 sm:py-14"
        >
          <Routes>
            <Route path="/about" element={<Navigate to="/how-it-works" replace />} />
            <Route path="*" element={<ConvertPage />} />
          </Routes>
        </main>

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
            <p>Free software · AGPL-3.0 · v{__APP_VERSION__}</p>
          </div>
        </footer>

        <Modal
          open={pathname === '/how-it-works'}
          title="How it works"
          lead={
            <>
              Files convert inside your browser.
              <br className="sm:hidden" /> No upload, no server.
            </>
          }
          onClose={close}
          testId="modal-how-it-works"
        >
          <HowItWorksPage />
        </Modal>
        <Modal
          open={pathname === '/capabilities'}
          title="Capabilities"
          lead={
            <>
              Probed live, in this tab and in a worker.
              <br className="sm:hidden" /> Nothing leaves the page.
            </>
          }
          onClose={close}
          testId="modal-capabilities"
        >
          <CapabilitiesPage />
        </Modal>
        <Modal
          open={pathname === '/formats'}
          title="Formats"
          lead="Every format this page reads or writes."
          onClose={close}
          testId="modal-formats"
        >
          <FormatMap />
        </Modal>
      </div>
    </MotionConfig>
  );
}
