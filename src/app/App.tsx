import { DropZone } from '../components/DropZone';
import { JobList } from '../components/JobList';
import { TrustBanner } from '../components/TrustBanner';

export function App() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-slate-800 px-6 py-4">
        <h1 className="text-lg font-semibold tracking-tight">Convert</h1>
        <TrustBanner />
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-10">
        <section>
          <h2 className="text-3xl font-semibold tracking-tight">
            Convert files without uploading them.
          </h2>
          <p className="mt-2 text-slate-400">
            Images, audio, and video, converted by your own browser. Nothing leaves your device.
          </p>
        </section>
        <DropZone />
        <JobList />
      </main>

      <footer className="border-t border-slate-800 px-6 py-4 text-xs text-slate-500">
        Free software · AGPL-3.0 · v0.1.0
      </footer>
    </div>
  );
}
