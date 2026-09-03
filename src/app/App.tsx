import { MotionConfig } from 'motion/react';
import { useEffect } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Brand } from '../components/Brand';
import { TrustBanner } from '../components/TrustBanner';
import { AboutPage } from '../pages/AboutPage';
import { CapabilitiesPage } from '../pages/CapabilitiesPage';
import { ConvertPage } from '../pages/ConvertPage';

const PAGE_TITLES: Record<string, string> = {
  '/': 'Convert — in-browser file converter',
  '/about': 'About — Convert',
  '/capabilities': 'Capabilities — Convert',
};

const navClass = ({ isActive }: { isActive: boolean }) =>
  `nav-link flex items-center gap-2 ${isActive ? 'nav-link-active' : ''}`;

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
          <nav
            aria-label="Main"
            className="mx-auto flex max-w-5xl items-center gap-1 px-4 py-2.5 sm:px-6"
          >
            <NavLink to="/" end className={navClass}>
              <Brand className="size-6" />
              <span className="text-base font-semibold tracking-tight">Convert</span>
            </NavLink>
            <NavLink to="/about" className={navClass}>
              About
            </NavLink>
          </nav>
        </header>

        <main
          id="main"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-8 outline-none sm:px-6 sm:py-12"
        >
          <Routes>
            <Route path="/" element={<ConvertPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/how-it-works" element={<Navigate to="/about" replace />} />
            <Route path="/capabilities" element={<CapabilitiesPage />} />
            <Route path="*" element={<ConvertPage />} />
          </Routes>
        </main>

        <footer className="border-t border-slate-800/80">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 text-xs text-slate-500 sm:px-6">
            <TrustBanner />
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>Free software · AGPL-3.0 · v{__APP_VERSION__}</span>
              <Link
                to="/capabilities"
                className="text-slate-400 underline-offset-2 hover:text-white hover:underline"
              >
                Browser capabilities
              </Link>
            </p>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
