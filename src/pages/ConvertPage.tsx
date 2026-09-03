import { Link } from 'react-router-dom';
import { Brand } from '../components/Brand';
import { DropZone } from '../components/DropZone';
import { ExperimentalSwitch } from '../components/ExperimentalSwitch';
import { FormatExplorer } from '../components/FormatExplorer';
import { PropertyGlyph } from '../components/icons';
import { JobList } from '../components/JobList';

export function ConvertPage() {
  return (
    <>
      <section className="flex flex-col gap-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-300">
          <Brand className="size-6" />
          Convert
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          Convert files without uploading them.
        </h1>
        <p className="max-w-2xl text-pretty text-slate-400">
          Images, audio and video, converted by your own browser. No account, no queue, and nothing
          leaves your device.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/how-it-works" className="btn-outline" data-testid="open-how-it-works">
            <PropertyGlyph icon="route" className="size-4 text-sky-300" />
            How it works
          </Link>
          <Link to="/capabilities" className="btn-outline" data-testid="open-capabilities">
            <PropertyGlyph icon="cpu" className="size-4 text-sky-300" />
            Capabilities
          </Link>
          <ExperimentalSwitch className="ml-1 sm:ml-auto" />
        </div>
      </section>
      <DropZone />
      <JobList />
      <FormatExplorer />
    </>
  );
}
