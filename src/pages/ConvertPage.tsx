import { DropZone } from '../components/DropZone';
import { JobList } from '../components/JobList';

export function ConvertPage() {
  return (
    <>
      <section>
        <h2 className="text-3xl font-semibold tracking-tight">
          Convert files without uploading them.
        </h2>
        <p className="mt-2 text-slate-400">
          Images today, audio and video next, converted by your own browser. Nothing leaves your
          device.
        </p>
      </section>
      <DropZone />
      <JobList />
    </>
  );
}
