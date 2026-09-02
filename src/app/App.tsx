import { NavLink, Route, Routes } from 'react-router-dom';
import { PrivacySwitch } from '../components/PrivacySwitch';
import { TrustBanner } from '../components/TrustBanner';
import { CapabilitiesPage } from '../pages/CapabilitiesPage';
import { ConvertPage } from '../pages/ConvertPage';
import { HowItWorksPage } from '../pages/HowItWorksPage';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-2 py-1 text-sm ${isActive ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'}`;

export function App() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-slate-800 px-6 py-3">
        <div className="flex items-center gap-4">
          <h1 className="text-lg font-semibold tracking-tight">Convert</h1>
          <nav className="flex gap-1" aria-label="Main">
            <NavLink to="/" end className={navClass}>
              Convert
            </NavLink>
            <NavLink to="/how-it-works" className={navClass}>
              How it works
            </NavLink>
            <NavLink to="/capabilities" className={navClass}>
              Capabilities
            </NavLink>
          </nav>
        </div>
        <div className="flex items-center gap-4">
          <PrivacySwitch />
          <TrustBanner />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-10">
        <Routes>
          <Route path="/" element={<ConvertPage />} />
          <Route path="/how-it-works" element={<HowItWorksPage />} />
          <Route path="/capabilities" element={<CapabilitiesPage />} />
          <Route path="*" element={<ConvertPage />} />
        </Routes>
      </main>

      <footer className="border-t border-slate-800 px-6 py-4 text-xs text-slate-500">
        Free software · AGPL-3.0 · v0.2.0
      </footer>
    </div>
  );
}
