import { useEffect, useState } from 'react';
import { probeCapabilities, type Capability } from '../core/capabilities';
import { registry } from '../core/run';
import { getWorkerPool } from '../core/worker/pool';

interface Report {
  userAgent: string;
  main: Capability[];
  worker: Capability[] | null;
  workerError: string | null;
}

async function buildReport(): Promise<Report> {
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

const mark = (supported: boolean | undefined) =>
  supported === undefined ? (
    <span className="text-slate-600">–</span>
  ) : supported ? (
    <span className="text-emerald-300">yes</span>
  ) : (
    <span className="text-rose-300">no</span>
  );

/** Runtime capability dump (handoff §11): useful for bug reports and for the portfolio write-up. */
export function CapabilitiesPage() {
  const [report, setReport] = useState<Report | null>(null);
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
    await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const workerById = new Map((report?.worker ?? []).map((c) => [c.id, c]));

  return (
    <section className="flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Capabilities</h2>
          <p className="mt-1 text-sm text-slate-400">
            What this browser can decode and encode, probed live on the main thread and inside a
            worker.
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

      {report && (
        <>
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
        </>
      )}

      <h3 className="mt-4 text-lg font-medium">Converters</h3>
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
  );
}
