import { Brand } from './Brand';
import { PropertyGlyph } from './icons';
import { MemoryMeter } from './MemoryMeter';
import { useHelp } from './useHelp';

/**
 * The one header of the workbench: the mark, the privacy pill, the memory meter (where the
 * browser reports memory) and the help button. It never changes shape; the queue's own toolbar
 * carries the batch actions and the footer the experimental switch.
 */
export function Header() {
  const help = useHelp();
  const open = help.tab !== null;
  return (
    <header
      className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-panel px-3 sm:gap-4 sm:px-5"
      data-testid="header"
    >
      <Brand className="size-7 shrink-0" />
      <span className="text-[15px] font-semibold text-white">Convert</span>
      <span
        className="privacy-pill"
        tabIndex={0}
        title="Nothing leaves your device"
        data-testid="privacy-pill"
      >
        <PropertyGlyph icon="shield" className="size-3.5 shrink-0" />
        <span>Nothing leaves your device</span>
      </span>
      <span className="flex-1" />
      <MemoryMeter className="hidden sm:inline-flex" />
      <button
        type="button"
        className={`btn size-8 rounded-full border p-0 text-sm font-bold transition ${
          open
            ? 'border-sky-400 bg-tint text-sky-300'
            : 'border-line text-slate-400 hover:border-slate-500 hover:text-white'
        }`}
        onClick={help.toggle}
        aria-pressed={open}
        aria-label={open ? 'Close help' : 'Open help'}
        title="Help"
        data-testid="help-toggle"
      >
        ?
      </button>
    </header>
  );
}
