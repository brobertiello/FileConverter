import { useEffect, useState } from 'react';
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

function statRows(device: DeviceStats): Array<{ label: string; value: string }> {
  const gb = (value: number) => (value >= 10 ? Math.round(value) : Number(value.toFixed(1)));
  return [
    {
      label: 'Logical cores',
      value: device.cores === null ? 'not reported' : String(device.cores),
    },
    {
      label: 'Memory',
      value: device.memoryGb === null ? 'not reported' : `about ${device.memoryGb} GB`,
    },
    { label: 'Platform', value: `${device.platform}${device.mobile ? ' (mobile)' : ''}` },
    { label: 'GPU', value: device.gpu ?? 'not exposed' },
    {
      label: 'Screen',
      value: `${device.screen.width}×${device.screen.height} @${device.screen.dpr}×`,
    },
    { label: 'Cross-origin isolated', value: device.isolated ? 'yes' : 'no' },
    {
      label: 'Scratch storage',
      value:
        device.storageQuotaGb === null
          ? 'not reported'
          : `${gb(device.storageQuotaGb)} GB available${device.storageUsedMb !== null ? `, ${Math.round(device.storageUsedMb)} MB used` : ''}`,
    },
    {
      label: 'Network',
      value: device.downlinkMbps === null ? 'not reported' : `about ${device.downlinkMbps} Mbps`,
    },
  ];
}

/**
 * Runtime capability dump (handoff §11) plus a plain-language reading of this machine: what it
 * can convert, how many at once, and, after an opt-in measurement, roughly how long things take.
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
            What this browser and this machine can do, probed live on the main thread and inside a
            worker. Nothing here leaves the page.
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
          <h3 id="device-heading" className="text-lg font-medium">
            This device
          </h3>
          <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" data-testid="device-stats">
            {statRows(device).map((row) => (
              <div key={row.label} className="card flex flex-col gap-0.5 px-3 py-2.5">
                <dt className="section-label">{row.label}</dt>
                <dd className="truncate text-sm text-slate-100" title={row.value}>
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-400">
              What that means for conversions here.{' '}
              {measured
                ? 'Timings below come from a measurement on this machine.'
                : 'Measure to add real timings: a few seconds of CPU, nothing sent.'}
            </p>
            <button
              type="button"
              className="btn-primary"
              data-testid="measure-button"
              onClick={() => void measure()}
              disabled={measuring === 'running'}
            >
              {measuring === 'running'
                ? 'Measuring…'
                : measured
                  ? 'Measure again'
                  : 'Measure this device'}
            </button>
          </div>
          {measuring === 'failed' && (
            <p className="text-sm text-rose-300" role="alert">
              The measurement could not run in this browser.
            </p>
          )}
          {measured && (
            <p className="text-xs text-slate-500" data-testid="measured">
              Measured:{' '}
              {measured.videoFps !== null
                ? `${measured.videoCodec} ${measured.videoHardware ? 'hardware' : 'software'} encode at ${Math.round(measured.videoFps)} fps (${measured.videoFrame.width}×${measured.videoFrame.height})`
                : 'no WebCodecs video encoder'}
              {measured.webpMegapixelsPerSecond !== null
                ? ` · WebP encode at ${measured.webpMegapixelsPerSecond.toFixed(1)} megapixels/s`
                : ' · WebP encoder unavailable'}
            </p>
          )}

          <ul className="grid gap-2 sm:grid-cols-2">
            {readings.map((item) => (
              <li
                key={item.id}
                className="card flex gap-3 p-3.5"
                data-testid={`implication-${item.id}`}
              >
                <span
                  className={`mt-1.5 size-2 shrink-0 rounded-full ${TONE[item.tone]}`}
                  aria-hidden="true"
                />
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium text-white">{item.title}</p>
                  <p className="text-xs leading-relaxed text-slate-400">{item.text}</p>
                </div>
              </li>
            ))}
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
