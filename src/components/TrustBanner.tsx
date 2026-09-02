/**
 * The persistent trust line (handoff §9). It is a claim the user can verify, so it must stay
 * literally true: no analytics, no error reporting, no file bytes on the wire.
 */
export function TrustBanner() {
  const isolated = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
  return (
    <p data-testid="trust-banner" className="flex items-center gap-2 text-xs text-slate-400">
      <span className="inline-block size-2 rounded-full bg-emerald-400" aria-hidden="true" />
      <span>Nothing leaves your device. Check the Network tab.</span>
      <span
        className="text-slate-600"
        title={
          isolated
            ? 'Cross-origin isolated: multithreaded WASM is available.'
            : 'Not cross-origin isolated: heavy conversions will run single-threaded.'
        }
      >
        {isolated ? '· multithreaded' : '· single-threaded'}
      </span>
    </p>
  );
}
