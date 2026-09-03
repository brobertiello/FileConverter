import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { PropertyGlyph, type GlyphName } from '../components/icons';
import { HELP } from '../components/help';
import { InfoTip } from '../components/InfoTip';
import { ProbesGrid } from '../components/ProbesGrid';
import { ChipsSkeleton, DeviceSkeleton } from '../components/Skeletons';
import { Tabs } from '../components/Tabs';
import { probeCapabilities, type Capability } from '../core/capabilities';
import { describeDevice, type DeviceStats } from '../core/device';
import { implications, type Implication, type Measurements } from '../core/estimates';
import { getWorkerPool } from '../core/worker/pool';

interface Report {
  userAgent: string;
  device: DeviceStats | null;
  main: Capability[];
  worker: Capability[] | null;
  workerError: string | null;
}

async function buildReport(): Promise<Report> {
  const [main, device] = await Promise.all([
    probeCapabilities(),
    describeDevice().catch(() => null),
  ]);
  let worker: Capability[] | null = null;
  let workerError: string | null = null;
  try {
    worker = await getWorkerPool().run((api) => api.probeCapabilities());
  } catch (error) {
    workerError = error instanceof Error ? error.message : String(error);
  }
  return { userAgent: navigator.userAgent, device, main, worker, workerError };
}

const TONE: Record<Implication['tone'], string> = {
  good: 'bg-emerald-400',
  note: 'bg-sky-400',
  warn: 'bg-amber-400',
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
      className="flex items-start gap-3 py-2.5 text-sm"
      data-testid={`implication-${item.id}`}
    >
      <span
        className={`mt-2 size-1.5 shrink-0 rounded-full ${TONE[item.tone]}`}
        aria-hidden="true"
      />
      <PropertyGlyph icon={item.icon} className="mt-0.5 size-4 shrink-0" toned />
      <p className="min-w-0">
        <span className="font-medium text-slate-100">{item.headline}</span>
        {item.detail && <span className="text-slate-500"> · {item.detail}</span>}
      </p>
    </Row>
  );
}

interface Tile {
  icon: GlyphName;
  label: string;
  value: string;
  tone?: 'good' | 'warn';
}

/** Only what changes a conversion: cores, memory, GPU, isolation, scratch space, network. */
function tiles(device: DeviceStats): Tile[] {
  const gb = (value: number) => (value >= 10 ? String(Math.round(value)) : value.toFixed(1));
  return [
    { icon: 'cpu', label: 'Cores', value: device.cores === null ? '—' : String(device.cores) },
    {
      icon: 'memory',
      label: 'Memory',
      value: device.memoryGb === null ? '—' : `${device.memoryGb} GB`,
    },
    { icon: 'gpu', label: 'GPU', value: device.gpu ?? 'not exposed' },
    {
      icon: 'shield',
      label: 'WebAssembly',
      value: device.isolated ? 'Multithreaded' : 'Single-threaded',
      tone: device.isolated ? 'good' : 'warn',
    },
    {
      icon: 'storage',
      label: 'Scratch space',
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
 * Two tabs: this machine and what it means (with an opt-in speed measurement), and the raw
 * capability probes (handoff §11).
 */
export function CapabilitiesPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [measured, setMeasured] = useState<Measurements | null>(null);
  const [measuring, setMeasuring] = useState<'idle' | 'running' | 'failed'>('idle');

  useEffect(() => {
    let cancelled = false;
    void buildReport().then((r) => {
      if (!cancelled) setReport(r);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const measure = async () => {
    setMeasuring('running');
    try {
      setMeasured(await getWorkerPool().run((api) => api.benchmark()));
      setMeasuring('idle');
    } catch {
      setMeasuring('failed');
    }
  };

  const device = report?.device ?? null;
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

  const deviceTab = device ? (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-slate-400">Only what changes a conversion.</p>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="device-stats">
        {tiles(device).map((tile) => (
          <div key={tile.label} className="card flex items-center gap-3 px-3 py-2.5">
            <span
              className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-800/80"
              aria-hidden="true"
            >
              <PropertyGlyph
                icon={tile.icon}
                className={tile.tone === 'warn' ? 'size-5 text-rose-300' : 'size-5'}
                toned={tile.tone !== 'warn'}
              />
            </span>
            <div className="min-w-0">
              <dt className="section-label">{tile.label}</dt>
              <dd className="truncate text-xs text-slate-100 sm:text-sm" title={tile.value}>
                {tile.value}
              </dd>
            </div>
          </div>
        ))}
      </dl>

      <ul className="card divide-y divide-slate-800/80 px-4" data-testid="device-facts">
        {facts.map((item) => (
          <Reading key={item.id} item={item} />
        ))}
      </ul>

      <section className="flex flex-col gap-2 pt-1" data-testid="speed-section" aria-label="Speed">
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
            className="btn-outline"
            data-testid="measure-button"
            onClick={() => void measure()}
            disabled={measuring === 'running'}
          >
            {measuring === 'running' ? 'Measuring…' : measured ? 'Measure again' : 'Measure speed'}
          </button>
        </div>
        {measuring === 'failed' && (
          <p className="text-sm text-rose-300" role="alert">
            The measurement could not run in this browser.
          </p>
        )}
        <ul className="card divide-y divide-slate-800/80 px-4">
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
                className="flex items-start gap-3 overflow-hidden py-2.5 text-sm text-slate-500"
              >
                <span
                  className="mt-2 size-1.5 shrink-0 rounded-full bg-slate-700"
                  aria-hidden="true"
                />
                <PropertyGlyph icon="video" className="mt-0.5 size-4 shrink-0 text-slate-600" />
                <p>
                  {measuring === 'running'
                    ? 'Measuring: a few seconds of video and one large picture, on this device.'
                    : 'Measure speed to add encode timings for video and photos.'}
                </p>
              </motion.li>
            )}
          </AnimatePresence>
        </ul>
      </section>
    </div>
  ) : (
    <DeviceSkeleton />
  );

  const probesTab = report ? (
    <div className="flex flex-col gap-3">
      {report.workerError && (
        <p className="text-sm text-rose-300">Worker probe failed: {report.workerError}</p>
      )}
      <ProbesGrid main={report.main} worker={report.worker} userAgent={report.userAgent} />
    </div>
  ) : (
    <ChipsSkeleton />
  );

  return (
    <Tabs
      label="Capabilities"
      tabs={[
        {
          id: 'device',
          label: (
            <span className="inline-flex items-center gap-1.5">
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
            </span>
          ),
          content: deviceTab,
        },
        { id: 'probes', label: 'Probes', content: probesTab },
      ]}
    />
  );
}
