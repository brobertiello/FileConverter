/** Pulsing placeholders shaped like the content they stand in for, so nothing jumps on load. */

export function Bar({ className }: { className: string }) {
  return (
    <span className={`block animate-pulse rounded bg-slate-800 ${className}`} aria-hidden="true" />
  );
}

/** Same shape as the loaded "This device" tab: six tiles and five bullet lines. */
export function DeviceSkeleton() {
  const widths = ['w-2/3', 'w-1/2', 'w-3/5', 'w-2/5', 'w-1/2'];
  return (
    <div className="flex flex-col gap-4" data-testid="device-skeleton" aria-busy="true">
      <div className="flex items-center justify-between gap-3">
        <Bar className="h-3.5 w-48" />
        <Bar className="h-9 w-32 rounded-lg" />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="card flex items-center gap-3 px-3 py-2.5">
            <Bar className="size-9 rounded-lg" />
            <div className="flex flex-col gap-1.5">
              <Bar className="h-2 w-14" />
              <Bar className="h-3 w-20" />
            </div>
          </div>
        ))}
      </div>
      <div className="card divide-y divide-slate-800/80 px-4">
        {widths.map((width, i) => (
          <div key={i} className="flex items-center gap-3 py-3">
            <Bar className="size-1.5 rounded-full" />
            <Bar className="size-4 rounded" />
            <Bar className={`h-3 ${width}`} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Six rows of chips, like the probes grid. */
export function ChipsSkeleton() {
  const counts = [6, 3, 4, 5, 4, 3];
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      {counts.map((count, row) => (
        <div
          key={row}
          className="flex flex-col gap-1.5 sm:grid sm:grid-cols-[8rem_1fr] sm:items-start sm:gap-x-2"
        >
          <Bar className="h-3 w-24 sm:mt-[5px]" />
          <div className="flex flex-wrap gap-x-1.5 gap-y-2">
            {Array.from({ length: count }, (_, i) => (
              <Bar
                key={i}
                className={`h-6 rounded-full ${['w-24', 'w-16', 'w-20', 'w-14', 'w-28', 'w-16'][(i + row) % 6]}`}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Rows of a table that has not arrived yet. */
export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="card flex flex-col divide-y divide-slate-800/80 px-4" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-6 py-2.5">
          <Bar className="h-3 w-1/2" />
          <Bar className="h-3 w-8" />
          <Bar className="h-3 w-8" />
        </div>
      ))}
    </div>
  );
}
