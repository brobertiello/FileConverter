import { useJobs } from '../store/jobs';
import { HELP } from './help';
import { InfoTip } from './InfoTip';

/** The global "strip all metadata" override (handoff §6). Wins over every per-file option. */
export function PrivacySwitch() {
  const stripAll = useJobs((state) => state.settings.stripAllMetadata);
  const setSettings = useJobs((state) => state.setSettings);
  return (
    <label className="flex min-w-0 cursor-pointer items-center gap-1.5 text-xs font-medium whitespace-nowrap text-slate-300 select-none sm:gap-2">
      <input
        type="checkbox"
        role="switch"
        aria-checked={stripAll}
        data-testid="privacy-switch"
        checked={stripAll}
        onChange={(event) => setSettings({ stripAllMetadata: event.target.checked })}
        className="switch"
      />
      <span className="min-w-0 truncate">
        Strip <span className="hidden sm:inline">all </span>metadata
      </span>
      <InfoTip
        text={HELP.stripAll}
        label="What stripping all metadata does"
        testId="info-strip-all"
      />
    </label>
  );
}
