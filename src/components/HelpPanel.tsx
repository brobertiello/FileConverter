import { AnimatePresence, motion } from 'motion/react';
import { useId } from 'react';
import { CapabilitiesPage } from '../pages/CapabilitiesPage';
import { HowItWorksPage } from '../pages/HowItWorksPage';
import { FormatMap } from './FormatMap';
import { PropertyGlyph, type GlyphName } from './icons';
import type { HelpTab } from './useHelp';

const TABS: Array<{ id: HelpTab; label: string; icon: GlyphName }> = [
  { id: 'how', label: 'How it works', icon: 'route' },
  { id: 'formats', label: 'Formats', icon: 'frames' },
  { id: 'device', label: 'This device', icon: 'cpu' },
];

/**
 * The help: three tabs in the side panel (or the sheet), driven by the route. Arrow keys move
 * between tabs, Home and End jump, and only the selected tab is in the tab order.
 */
export function HelpPanel({
  tab,
  onTab,
  onClose,
}: {
  tab: HelpTab;
  onTab: (tab: HelpTab) => void;
  onClose: () => void;
}) {
  const base = useId();
  const index = Math.max(
    0,
    TABS.findIndex((candidate) => candidate.id === tab)
  );
  const move = (delta: number) => {
    const next = TABS[(index + delta + TABS.length) % TABS.length]!;
    onTab(next.id);
    document.getElementById(`${base}-tab-${next.id}`)?.focus();
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col" data-testid="help-panel" aria-label="Help">
      <div className="flex shrink-0 items-center gap-0.5 border-b border-line py-2.5 pr-2.5 pl-3 sm:pl-5">
        <span className="section-label mr-2 hidden xl:inline">Help</span>
        <div role="tablist" aria-label="Help" className="flex min-w-0 gap-0.5">
          {TABS.map((candidate, i) => {
            const active = candidate.id === tab;
            return (
              <button
                key={candidate.id}
                type="button"
                role="tab"
                id={`${base}-tab-${candidate.id}`}
                aria-selected={active}
                aria-controls={`${base}-panel-${candidate.id}`}
                tabIndex={active ? 0 : -1}
                data-testid={`tab-${candidate.id}`}
                onClick={() => onTab(candidate.id)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowRight') move(1);
                  else if (event.key === 'ArrowLeft') move(-1);
                  else if (event.key === 'Home') move(-i);
                  else if (event.key === 'End') move(TABS.length - 1 - i);
                  else return;
                  event.preventDefault();
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-xs font-semibold whitespace-nowrap transition focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none xl:px-2.5 ${
                  active ? 'bg-tint text-sky-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                <PropertyGlyph icon={candidate.icon} className="size-3.5" toned />
                {candidate.label}
              </button>
            );
          })}
        </div>
        <span className="flex-1" />
        <button
          type="button"
          className="btn-icon shrink-0"
          onClick={onClose}
          aria-label="Close help"
          data-testid="help-close"
        >
          <svg
            viewBox="0 0 20 20"
            className="size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <path strokeLinecap="round" d="m5 5 10 10M15 5 5 15" />
          </svg>
        </button>
      </div>
      <div className="relative min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            role="tabpanel"
            id={`${base}-panel-${tab}`}
            aria-labelledby={`${base}-tab-${tab}`}
            data-testid={`panel-${tab}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="flex min-h-full flex-col"
          >
            {tab === 'how' && <HowItWorksPage onShowFormats={() => onTab('formats')} />}
            {tab === 'formats' && <FormatMap />}
            {tab === 'device' && <CapabilitiesPage />}
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
