import { ExperimentalSwitch } from './ExperimentalSwitch';

/** The credit, the experimental switch and the licence, at the bottom of the queue. */
export function Footer({ className = '' }: { className?: string }) {
  return (
    <footer
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1 pt-3 text-xs text-slate-500 ${className}`}
      data-testid="footer"
    >
      <p data-testid="footer-credit">
        Developed by{' '}
        <a
          href="https://brobertiello.com"
          className="font-semibold text-slate-400 transition hover:text-white"
        >
          Brandon Robertiello
        </a>
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ExperimentalSwitch />
        <p>Free software · AGPL-3.0 · v{__APP_VERSION__}</p>
      </div>
    </footer>
  );
}
