import { useJobs } from '../store/jobs';

/** The global "strip all metadata" override (handoff §6). Wins over every per-file option. */
export function PrivacySwitch() {
  const stripAll = useJobs((state) => state.settings.stripAllMetadata);
  const setSettings = useJobs((state) => state.setSettings);
  return (
    <label
      className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-300 select-none"
      title="Force every conversion to drop EXIF, GPS, tags and other metadata"
    >
      <input
        type="checkbox"
        role="switch"
        aria-checked={stripAll}
        data-testid="privacy-switch"
        checked={stripAll}
        onChange={(event) => setSettings({ stripAllMetadata: event.target.checked })}
        className="switch"
      />
      <span>
        Strip <span className="hidden sm:inline">all </span>metadata
      </span>
    </label>
  );
}
