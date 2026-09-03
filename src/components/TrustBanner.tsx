/**
 * The persistent trust line (handoff §9). It is a claim the user can verify, so it must stay
 * literally true: no analytics, no error reporting, no file bytes on the wire.
 */
export function TrustBanner() {
  const isolated = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
  return (
    <p
      data-testid="trust-banner"
      className="pill border-emerald-400/20 bg-emerald-400/10 text-emerald-100"
      title={
        isolated
          ? 'Cross-origin isolated: multithreaded WebAssembly is available.'
          : 'Not cross-origin isolated: heavy conversions run single-threaded.'
      }
    >
      <span className="relative flex size-2" aria-hidden="true">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden" />
        <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
      </span>
      <span>
        Nothing leaves your device.
        <span className="hidden sm:inline"> Check the Network tab.</span>
      </span>
      <span className="hidden text-emerald-300/60 md:inline">
        · {isolated ? 'multithreaded' : 'single-threaded'}
      </span>
    </p>
  );
}
