import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { PropertyGlyph, type GlyphName } from '../components/icons';
import { HELP } from '../components/help';
import { InfoTip } from '../components/InfoTip';
import { ProbesGrid } from '../components/ProbesGrid';
import { ChipsSkeleton, DeviceSkeleton } from '../components/Skeletons';
import { probeCapabilities, type Capability } from '../core/capabilities';
import type { DeviceStats } from '../core/device';
import { formatBytes } from '../core/errors';
import { implications, type Implication } from '../core/estimates';
import type { MemorySample } from '../core/memory';
import { getWorkerPool } from '../core/worker/pool';
import { useDevice } from '../store/device';

interface Probes {
  userAgent: string;
  main: Capability[];
  worker: Capability[] | null;
  workerError: string | null;
}

async function runProbes(): Promise<Probes> {
  const main = await probeCapabilities();
  let worker: Capability[] | null = null;
  let workerError: string | null = null;
  try {
    worker = await getWorkerPool().run((api) => api.probeCapabilities());
  } catch (error) {
    workerError = error instanceof Error ? error.message : String(error);
  }
  return { userAgent: navigator.userAgent, main, worker, workerError };
}

/** The glyph on a reading takes the tone of what it says. */
const TONE: Record<Implication['tone'], string> = {
  good: 'text-emerald-300',
  note: 'text-sky-300',
  warn: 'text-amber-300',
};

/** The readings that come from the speed measurement rather than from what the browser reports. */
const SPEED_IDS: ReadonlySet<string> = new Set(['video', 'image']);

function Reading({ item, animated = false }: { item: Implication; animated?: boolean }) {
  const Row = animated ? motion.li : 'li';
  const motionProps = animated
    ? {
        layout: 'position' as const,
        initial: { opacity: 0, y: 6 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0 },
        transition: { duration: 0.2, ease: 'easeOut' as const },
      }
    : {};
  return (
    <Row
      {...motionProps}
      className="flex items-start gap-2.5 px-3 py-2 text-xs"
      data-testid={`implication-${item.id}`}
    >
      <PropertyGlyph icon={item.icon} className={`mt-0.5 size-3.5 shrink-0 ${TONE[item.tone]}`} />
      <p className="min-w-0">
        <span className="font-semibold text-slate-100">{item.headline}</span>
        {item.detail && <span className="text-slate-500"> · {item.detail}</span>}
      </p>
    </Row>
  );
}

interface Tile {
  icon: GlyphName;
  label: string;
  value: string;
  /** A second, live line under the value (memory in use right now). */
  live?: string;
  tone?: 'good' | 'warn';
}

/** Only what changes a conversion: cores, memory, GPU, isolation, scratch space, network. */
function tiles(device: DeviceStats, memory: MemorySample | null): Tile[] {
  const gb = (value: number) => (value >= 10 ? String(Math.round(value)) : value.toFixed(1));
  return [
    { icon: 'cpu', label: 'Cores', value: device.cores === null ? '—' : String(device.cores) },
    {
      icon: 'memory',
      label: 'Memory',
      value: device.memoryGb === null ? '—' : `${device.memoryGb} GB`,
      ...(memory ? { live: `${formatBytes(memory.bytes)} in use` } : {}),
    },
    { icon: 'gpu', label: 'GPU', value: device.gpu ?? 'not exposed' },
    {
      icon: 'shield',
      label: 'WebAssembly',
      value: device.isolated ? 'Multithreaded' : 'Single-thread',
      tone: device.isolated ? 'good' : 'warn',
    },
    {
      icon: 'storage',
      label: 'Scratch',
      value: device.storageQuotaGb === null ? '—' : `${gb(device.storageQuotaGb)} GB`,
    },
    {
      icon: 'network',
      label: 'Network',
      value: device.downlinkMbps === null ? '—' : `${device.downlinkMbps} Mbps`,
    },
  ];
}

/**
 * The This device tab: this machine and what it means, memory in use right now, an opt-in speed
 * measurement (kept in the device store, so the estimates in the inspector can use it), and the
 * raw capability probes (handoff §11), in one column.
 */
export function CapabilitiesPage() {
  const device = useDevice((state) => state.stats);
  const load = useDevice((state) => state.load);
  const measured = useDevice((state) => state.measured);
  const measuring = useDevice((state) => state.measuring);
  const measure = useDevice((state) => state.measure);
  const memory = useDevice((state) => state.memory);
  const [probes, setProbes] = useState<Probes | null>(null);

  useEffect(() => {
    void load();
    let cancelled = false;
    void runProbes().then((result) => {
      if (!cancelled) setProbes(result);
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const readings = device
    ? implications(
        {
          cores: device.cores,
          memoryGb: device.memoryGb,
          mobile: device.mobile,
          isolated: device.isolated,
          storageQuotaGb: device.storageQuotaGb,
          downlinkMbps: device.downlinkMbps,
        },
        measured
      )
    : [];
  const facts = readings.filter((item) => !SPEED_IDS.has(item.id));
  const speed = readings.filter((item) => SPEED_IDS.has(item.id));

  return (
    <div className="flex flex-col gap-3 text-xs">
      <div className="flex items-center justify-between gap-3">
        <p className="section-label inline-flex items-center gap-1.5">
          This device
          {device && (
            <span
              className="inline-flex"
              data-testid={device.mobile ? 'device-phone' : 'device-desktop'}
              title={device.mobile ? 'A phone or tablet' : 'A desktop or laptop'}
            >
              <PropertyGlyph
                icon={device.mobile ? 'phone' : 'desktop'}
                className="size-3.5 text-slate-400"
              />
            </span>
          )}
        </p>
        <span className="text-[11px] text-slate-500">Only what changes a conversion.</span>
      </div>

      {device ? (
        <>
          <dl className="grid grid-cols-3 gap-2" data-testid="device-stats">
            {tiles(device, memory).map((tile) => (
              <div
                key={tile.label}
                className="rounded-[10px] border border-line bg-well px-2.5 py-2"
              >
                <dt className="flex items-center gap-1.5 text-[0.6rem] tracking-[0.1em] text-slate-500 uppercase">
                  <PropertyGlyph
                    icon={tile.icon}
                    className={tile.tone === 'warn' ? 'size-3.5 text-amber-300' : 'size-3.5'}
                    toned={tile.tone !== 'warn'}
                  />
                  {tile.label}
                </dt>
                <dd
                  className={`mt-0.5 truncate font-semibold ${tile.tone === 'warn' ? 'text-amber-300' : 'text-slate-100'}`}
                  title={tile.value}
                >
                  {tile.value}
                  {tile.live && (
                    <span
                      className="block truncate text-[11px] font-normal text-slate-400 tabular-nums"
                      data-testid="memory-live"
                    >
                      {tile.live}
                    </span>
                  )}
                </dd>
              </div>
            ))}
          </dl>

          <ul className="card rows" data-testid="device-facts">
            {facts.map((item) => (
              <Reading key={item.id} item={item} />
            ))}
          </ul>

          <section
            className="flex flex-col gap-2 pt-1"
            data-testid="speed-section"
            aria-label="Speed"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="section-label flex items-center gap-2">
                Speed
                <InfoTip
                  text={HELP.measure}
                  label="What measuring does"
                  testId="info-measure"
                  className="normal-case tracking-normal"
                />
              </p>
              <button
                type="button"
                className="btn-outline px-3 py-1.5 text-xs"
                data-testid="measure-button"
                onClick={() => void measure()}
                disabled={measuring === 'running'}
              >
                {measuring === 'running'
                  ? 'Measuring…'
                  : measured
                    ? 'Measure again'
                    : 'Measure speed'}
              </button>
            </div>
            {measuring === 'failed' && (
              <p className="text-rose-300" role="alert">
                The measurement could not run in this browser.
              </p>
            )}
            <ul className="card rows">
              <AnimatePresence initial={false}>
                {speed.map((item) => (
                  <Reading key={item.id} item={item} animated />
                ))}
                {!measured && (
                  <motion.li
                    key="measure-hint"
                    initial={false}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="flex items-start gap-2.5 overflow-hidden px-3 py-2 text-slate-500"
                  >
                    <PropertyGlyph
                      icon="video"
                      className="mt-0.5 size-3.5 shrink-0 text-slate-600"
                    />
                    <p>
                      {measuring === 'running'
                        ? 'Measuring: a few seconds of video and one large picture, on this device.'
                        : 'Measure speed to add encode timings for video and photos, here and as estimates for each file. Nothing is uploaded.'}
                    </p>
                  </motion.li>
                )}
              </AnimatePresence>
            </ul>
          </section>
        </>
      ) : (
        <DeviceSkeleton />
      )}

      <hr className="mt-1 border-line" />
      <div className="flex items-baseline justify-between gap-3">
        <p className="section-label">Probes</p>
        <span className="text-[11px] text-slate-500">amber = tab and worker disagree</span>
      </div>
      {probes ? (
        <div className="flex flex-col gap-3">
          {probes.workerError && (
            <p className="text-rose-300">Worker probe failed: {probes.workerError}</p>
          )}
          <ProbesGrid main={probes.main} worker={probes.worker} userAgent={probes.userAgent} />
        </div>
      ) : (
        <ChipsSkeleton />
      )}
    </div>
  );
}
