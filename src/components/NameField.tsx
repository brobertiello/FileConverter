import { useId, useState } from 'react';
import { formatForMime } from '../core/formats';
import { baseName, cleanBaseName } from '../core/naming';
import { useJobs, type Job } from '../store/jobs';
import { HELP } from './help';
import { InfoTip } from './InfoTip';

/**
 * The name the result is saved under, editable before or after converting. The extension is
 * not the user's to type: it follows the target, or the result once there is one. A name that
 * is empty, or nothing but characters a file system refuses, falls back to the source's own,
 * which the field shows as its placeholder.
 */
export function NameField({ job }: { job: Job }) {
  const updateJob = useJobs((state) => state.updateJob);
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const mime = job.result?.mime ?? job.target;
  if (!mime) return null;
  const ext = formatForMime(mime)?.extensions[0] ?? '';
  const fallback = cleanBaseName(baseName(job.file.name)) || 'converted';
  const commit = () => {
    if (draft === null) return;
    const next = cleanBaseName(draft);
    updateJob(job.id, { outputName: next && next !== fallback ? next : null });
    setDraft(null);
  };

  return (
    <div className="flex flex-col gap-1 text-slate-300" data-testid="name-field">
      <span className="flex items-center justify-between gap-2 text-xs font-medium text-slate-400">
        <label htmlFor={id}>Save as</label>
        <InfoTip text={HELP.field.fileName} label="About the file name" />
      </span>
      <div className="flex items-center gap-1.5">
        <span className="relative flex min-w-0 flex-1 items-center">
          <input
            id={id}
            type="text"
            className="field pr-16"
            data-testid="output-name"
            value={draft ?? job.outputName ?? ''}
            placeholder={fallback}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                commit();
                event.currentTarget.blur();
              } else if (event.key === 'Escape') {
                setDraft(null);
                event.currentTarget.blur();
              }
            }}
          />
          <span
            className="pointer-events-none absolute right-2.5 text-xs text-slate-500"
            data-testid="output-ext"
          >
            .{ext}
          </span>
        </span>
        {job.outputName !== null && (
          <button
            type="button"
            className="btn-icon shrink-0"
            aria-label="Use the original name"
            title="Use the original name"
            data-testid="output-name-reset"
            onClick={() => updateJob(job.id, { outputName: null })}
          >
            <svg
              viewBox="0 0 20 20"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M8 5 4 9l4 4" />
              <path d="M4 9h8a4 4 0 0 1 0 8H9" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
