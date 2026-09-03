import { AnimatePresence, motion } from 'motion/react';
import { AutoHeight } from './AutoHeight';
import { useId, useState, type ReactNode } from 'react';

export interface TabSpec {
  id: string;
  label: ReactNode;
  content: ReactNode;
}

/**
 * Accessible tabs (WAI-ARIA tabs pattern): arrow keys move between tabs, Home/End jump, only
 * the selected tab is in the tab order. The strip sticks to the top of a scrolling container so
 * long panels scroll underneath it.
 */
export function Tabs({
  tabs,
  label,
  initial,
}: {
  tabs: TabSpec[];
  label: string;
  initial?: string;
}) {
  const [selected, setSelected] = useState(initial ?? tabs[0]?.id ?? '');
  const base = useId();
  const current = tabs.find((tab) => tab.id === selected) ?? tabs[0];

  const move = (from: number, delta: number) => {
    const next = tabs[(from + delta + tabs.length) % tabs.length];
    if (!next) return;
    setSelected(next.id);
    document.getElementById(`${base}-tab-${next.id}`)?.focus();
  };

  return (
    <div className="flex flex-col gap-4">
      {/* The sticky wrapper covers the modal body's top padding so nothing scrolls above the strip. */}
      <div className="modal-surface sticky -top-5 z-10 -mx-1 -mt-5 px-1 pt-5 pb-1">
        <div
          role="tablist"
          aria-label={label}
          className="flex gap-1 rounded-lg border border-slate-800/80 bg-slate-950/95 p-1"
        >
          {tabs.map((tab, index) => {
            const active = tab.id === current?.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`${base}-tab-${tab.id}`}
                aria-selected={active}
                aria-controls={`${base}-panel-${tab.id}`}
                tabIndex={active ? 0 : -1}
                data-testid={`tab-${tab.id}`}
                onClick={() => setSelected(tab.id)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowRight') move(index, 1);
                  else if (event.key === 'ArrowLeft') move(index, -1);
                  else if (event.key === 'Home') move(index, -index);
                  else if (event.key === 'End') move(index, tabs.length - 1 - index);
                  else return;
                  event.preventDefault();
                }}
                className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none ${
                  active ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>
      <AutoHeight>
        <AnimatePresence mode="wait" initial={false}>
          {current && (
            <motion.div
              key={current.id}
              role="tabpanel"
              id={`${base}-panel-${current.id}`}
              aria-labelledby={`${base}-tab-${current.id}`}
              data-testid={`panel-${current.id}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
            >
              {current.content}
            </motion.div>
          )}
        </AnimatePresence>
      </AutoHeight>
    </div>
  );
}
