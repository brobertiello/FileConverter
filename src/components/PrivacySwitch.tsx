import { useJobs } from '../store/jobs';

/** The global "strip all metadata" override (handoff §6). Wins over every per-file option. */
export function PrivacySwitch() {
  const stripAll = useJobs((state) => state.settings.stripAllMetadata);
  const setSettings = useJobs((state) => state.setSettings);
  return (
    <label
      className="flex cursor-pointer items-center gap-2 text-xs text-slate-300"
      title="Force every conversion to drop EXIF, GPS and other metadata"
    >
      <input
        type="checkbox"
        data-testid="privacy-switch"
        checked={stripAll}
        onChange={(event) => setSettings({ stripAllMetadata: event.target.checked })}
        className="accent-sky-400"
      />
      Strip all metadata
    </label>
  );
}
