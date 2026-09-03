import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { Brand } from '../components/Brand';
import { DropZone } from '../components/DropZone';
import { ExperimentalSwitch } from '../components/ExperimentalSwitch';
import { FormatExplorer } from '../components/FormatExplorer';
import { PropertyGlyph } from '../components/icons';
import { JobList } from '../components/JobList';
import { useJobs } from '../store/jobs';

const settle = { duration: 0.3, ease: [0.22, 1, 0.36, 1] as const };

/**
 * Three bands: the introduction stays at the top, the drop zone and the files sit centred in
 * whatever height the viewport spares, and the format map is pinned to the bottom. When the
 * list gains or loses a card the centred band re-centres, and the drop zone glides rather
 * than jumps; height changes that animate on their own (a drawer, the map folding) move it
 * frame by frame through the flex layout.
 */
export function ConvertPage() {
  // Re-render on list changes so the position animations below see the new layout.
  useJobs((state) => state.jobs.length);
  return (
    <>
      <section className="flex flex-col gap-4" data-testid="hero">
        <div className="flex items-center gap-3">
          <Brand className="size-8 shrink-0 sm:size-9" />
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Convert files <strong className="font-extrabold text-white">without uploading</strong>{' '}
            them.
          </h1>
        </div>
        <p className="max-w-2xl text-balance text-slate-400">
          Images, audio and video, converted by your own browser. Nothing leaves your device.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/how-it-works"
            className="btn-outline max-sm:px-2"
            data-testid="open-how-it-works"
          >
            <PropertyGlyph icon="route" className="size-4" toned />
            How it works
          </Link>
          <Link
            to="/capabilities"
            className="btn-outline max-sm:px-2"
            data-testid="open-capabilities"
          >
            <PropertyGlyph icon="cpu" className="size-4" toned />
            Capabilities
          </Link>
          <ExperimentalSwitch className="ml-auto" />
        </div>
      </section>
      <div className="flex flex-1 flex-col justify-center gap-8" data-testid="work-area">
        <motion.div layout="position" transition={settle}>
          <DropZone />
        </motion.div>
        <motion.div layout="position" transition={settle} className="empty:hidden">
          <JobList />
        </motion.div>
      </div>
      <div className="mt-auto">
        <FormatExplorer />
      </div>
    </>
  );
}
