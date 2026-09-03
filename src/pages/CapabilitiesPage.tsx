import { useEffect, useState } from 'react';
import { PropertyGlyph, type GlyphName } from '../components/icons';
import { probeCapabilities, type Capability } from '../core/capabilities';
import { describeDevice, type DeviceStats } from '../core/device';
import { implications, type Implication, type Measurements } from '../core/estimates';
import { registry } from '../core/run';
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

const mark = (supported: boolean | undefined) =>
  supported === undefined ? (
    <span className="text-slate-600">–</span>
  ) : supported ? (
    <span className="text-emerald-300">yes</span>
  ) : (
    <span className="text-rose-300">no</span>
  );

const TONE: Record<Implication['tone'], string> = {
  good: 'bg-emerald-400',
  note: 'bg-sky-400',
  warn: 'bg-amber-400',
};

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
 * Runtime capability dump (handoff §11) plus a reading of this machine: what it can convert,
 * how many at once, and, after an opt-in measurement, roughly how long things take.
 */
export function CapabilitiesPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [measured, setMeasured] = useState<Measurements | null>(null);
  const [measuring, setMeasuring] = useState<'idle' | 'running' | 'failed'>('idle');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void buildReport().then((r) => {
      if (!cancelled) setReport(r);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const copy = async () => {
    if (!report) return;
    await navigator.clipboard.writeText(JSON.stringify({ ...report, measured }, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const measure = async () => {
    setMeasuring('running');
    try {
      setMeasured(await getWorkerPool().run((api) => api.benchmark()));
      setMeasuring('idle');
    } catch {
      setMeasuring('failed');
    }
  };

  const workerById = new Map((report?.worker ?? []).map((c) => [c.id, c]));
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

  return (
    <section className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Capabilities</h2>
          <p className="mt-1 text-sm text-slate-400">
            Probed live, in this tab and in a worker. Nothing leaves the page.
          </p>
        </div>
        <button
          type="button"
          className="btn-outline"
          onClick={() => void copy()}
          disabled={!report}
        >
          {copied ? 'Copied' : 'Copy as JSON'}
        </button>
      </header>

      {!report && <p className="text-sm text-slate-400">Probing…</p>}

      {device && (
        <section className="flex flex-col gap-4" aria-labelledby="device-heading">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 id="device-heading" className="text-lg font-medium">
              This device
            </h3>
            <button
              type="button"
              className="btn-outline"
              data-testid="measure-button"
              onClick={() => void measure()}
              disabled={measuring === 'running'}
              title="Encodes a few synthetic frames and one picture in a worker. A few seconds of CPU, nothing sent."
            >
              {measuring === 'running'
                ? 'Measuring…'
                : measured
                  ? 'Measure again'
                  : 'Measure speed'}
            </button>
          </div>

          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="device-stats">
            {tiles(device).map((tile) => (
              <div key={tile.label} className="card flex items-center gap-3 px-3 py-2.5">
                <span
                  className={`flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-800/80 ${tile.tone === 'warn' ? 'text-amber-300' : 'text-sky-300'}`}
                  aria-hidden="true"
                >
                  <PropertyGlyph icon={tile.icon} className="size-5" />
                </span>
                <div className="min-w-0">
                  <dt className="section-label">{tile.label}</dt>
                  <dd className="truncate text-sm text-slate-100" title={tile.value}>
                    {tile.value}
                  </dd>
                </div>
              </div>
            ))}
          </dl>

          {measuring === 'failed' && (
            <p className="text-sm text-rose-300" role="alert">
              The measurement could not run in this browser.
            </p>
          )}

          <ul className="card divide-y divide-slate-800/80 px-4">
            {readings.map((item) => (
              <li
                key={item.id}
                className="flex items-start gap-3 py-2.5 text-sm"
                data-testid={`implication-${item.id}`}
              >
                <span
                  className={`mt-2 size-1.5 shrink-0 rounded-full ${TONE[item.tone]}`}
                  aria-hidden="true"
                />
                <PropertyGlyph icon={item.icon} className="mt-0.5 size-4 shrink-0 text-slate-400" />
                <p className="min-w-0">
                  <span className="font-medium text-slate-100">{item.headline}</span>
                  {item.detail && <span className="text-slate-500"> · {item.detail}</span>}
                </p>
              </li>
            ))}
            {!measured && (
              <li className="flex items-start gap-3 py-2.5 text-sm text-slate-500">
                <span
                  className="mt-2 size-1.5 shrink-0 rounded-full bg-slate-700"
                  aria-hidden="true"
                />
                <PropertyGlyph icon="video" className="mt-0.5 size-4 shrink-0 text-slate-600" />
                <p>Measure speed to add encode timings for video and photos.</p>
              </li>
            )}
          </ul>
        </section>
      )}

      {report && (
        <section className="flex flex-col gap-3" aria-labelledby="probes-heading">
          <h3 id="probes-heading" className="text-lg font-medium">
            Probes
          </h3>
          <p className="font-mono text-xs text-slate-500" data-testid="user-agent">
            {report.userAgent}
          </p>
          {report.workerError && (
            <p className="text-sm text-rose-300">Worker probe failed: {report.workerError}</p>
          )}
          <div className="card overflow-x-auto px-4 py-2">
            <table className="w-full text-sm" data-testid="capabilities-table">
              <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="py-1 pr-4">Capability</th>
                  <th className="py-1 pr-4">Main thread</th>
                  <th className="py-1 pr-4">Worker</th>
                  <th className="py-1">Detail</th>
                </tr>
              </thead>
              <tbody>
                {report.main.map((c) => (
                  <tr key={c.id} className="border-t border-slate-800/80">
                    <td className="py-1 pr-4">{c.label}</td>
                    <td className="py-1 pr-4">{mark(c.supported)}</td>
                    <td className="py-1 pr-4">{mark(workerById.get(c.id)?.supported)}</td>
                    <td className="py-1 font-mono text-xs text-slate-500">
                      {c.detail ?? workerById.get(c.id)?.detail ?? ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="flex flex-col gap-3" aria-labelledby="converters-heading">
        <h3 id="converters-heading" className="text-lg font-medium">
          Converters
        </h3>
        <div className="card overflow-x-auto px-4 py-2">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="py-1 pr-4">Id</th>
                <th className="py-1 pr-4">Strategy</th>
                <th className="py-1 pr-4">Runs on</th>
                <th className="py-1 pr-4">Inputs</th>
                <th className="py-1">Outputs</th>
              </tr>
            </thead>
            <tbody>
              {registry.all().map((m) => (
                <tr key={m.id} className="border-t border-slate-800/80 align-top">
                  <td className="py-1 pr-4 font-mono text-xs">{m.id}</td>
                  <td className="py-1 pr-4">{m.strategy}</td>
                  <td className="py-1 pr-4">{m.runsOn ?? 'worker'}</td>
                  <td className="py-1 pr-4 text-xs text-slate-400">{m.inputs.join(', ')}</td>
                  <td className="py-1 text-xs text-slate-400">{m.outputs.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}
