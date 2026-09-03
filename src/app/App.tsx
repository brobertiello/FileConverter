import { MotionConfig } from 'motion/react';
import { useEffect } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Brand } from '../components/Brand';
import { PrivacySwitch } from '../components/PrivacySwitch';
import { TrustBanner } from '../components/TrustBanner';
import { CapabilitiesPage } from '../pages/CapabilitiesPage';
import { ConvertPage } from '../pages/ConvertPage';
import { HowItWorksPage } from '../pages/HowItWorksPage';

const PAGE_TITLES: Record<string, string> = {
  '/': 'Convert — in-browser file converter',
  '/how-it-works': 'How it works — Convert',
  '/capabilities': 'Capabilities — Convert',
};

const navClass = ({ isActive }: { isActive: boolean }) =>
  `nav-link ${isActive ? 'nav-link-active' : ''}`;

function usePageTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = PAGE_TITLES[pathname] ?? PAGE_TITLES['/']!;
  }, [pathname]);
}

export function App() {
  usePageTitle();
  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col">
        <a href="#main" className="skip-link">
          Skip to content
        </a>

        <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-slate-950/75 backdrop-blur-md">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 gap-y-2.5 px-4 py-2.5 sm:px-6">
            <Link
              to="/"
              className="flex items-center gap-2.5 rounded-lg focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none"
            >
              <Brand />
              <span className="text-base font-semibold tracking-tight">Convert</span>
            </Link>

            <nav
              aria-label="Main"
              className="order-3 -mx-1 flex w-full gap-1 overflow-x-auto pb-0.5 sm:order-none sm:w-auto sm:pb-0"
            >
              <NavLink to="/" end className={navClass}>
                Converter
              </NavLink>
              <NavLink to="/how-it-works" className={navClass}>
                How it works
              </NavLink>
              <NavLink to="/capabilities" className={navClass}>
                Capabilities
              </NavLink>
            </nav>

            <div className="ml-auto flex items-center gap-3 sm:gap-4">
              <PrivacySwitch />
              <TrustBanner />
            </div>
          </div>
        </header>

        <main
          id="main"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-8 outline-none sm:px-6 sm:py-12"
        >
          <Routes>
            <Route path="/" element={<ConvertPage />} />
            <Route path="/how-it-works" element={<HowItWorksPage />} />
            <Route path="/capabilities" element={<CapabilitiesPage />} />
            <Route path="*" element={<ConvertPage />} />
          </Routes>
        </main>

        <footer className="border-t border-slate-800/80">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-4 text-xs text-slate-500 sm:px-6">
            <p>Free software · AGPL-3.0 · v{__APP_VERSION__}</p>
            <p>
              Files never leave this tab.{' '}
              <Link
                to="/how-it-works"
                className="text-slate-400 underline-offset-2 hover:underline"
              >
                How that is guaranteed
              </Link>
            </p>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
