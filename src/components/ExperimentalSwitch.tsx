import { setExperimental } from '../core/run';
import { useJobs } from '../store/jobs';
import { HELP } from './help';
import { PropertyGlyph } from './icons';
import { InfoTip } from './InfoTip';

/**
 * Offers the experimental conversions: contact sheets, waveforms and spectrograms, image
 * sequences. Remembered in this browser; flipping it re-plans the files already on the page.
 */
export function ExperimentalSwitch({ className = '' }: { className?: string }) {
  const on = useJobs((state) => state.settings.experimental);
  return (
    <label
      className={`flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-300 select-none ${className}`}
    >
      <input
        type="checkbox"
        role="switch"
        aria-checked={on}
        data-testid="experimental-switch"
        checked={on}
        onChange={(event) => setExperimental(event.target.checked)}
        className="switch"
      />
      <span className="inline-flex items-center gap-1.5">
        <PropertyGlyph icon="flask" className="size-3.5 text-violet-300" />
        Experimental
      </span>
      <InfoTip
        text={HELP.experimental}
        label="What the experimental switch does"
        testId="info-experimental"
      />
    </label>
  );
}
