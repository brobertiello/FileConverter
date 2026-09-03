import { DropZone } from '../components/DropZone';
import { FormatHints } from '../components/FormatHints';
import { JobList } from '../components/JobList';
import { useJobs } from '../store/jobs';

export function ConvertPage() {
  const hasJobs = useJobs((state) => state.jobs.length > 0);
  return (
    <>
      <section className="flex flex-col gap-3">
        <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          Convert files without uploading them.
        </h2>
        <p className="max-w-2xl text-pretty text-slate-400">
          Images, audio and video, converted by your own browser. No account, no queue, and nothing
          leaves your device.
        </p>
      </section>
      <DropZone />
      <JobList />
      {!hasJobs && <FormatHints />}
    </>
  );
}
