/** Pulsing placeholders shaped like the content they stand in for, so nothing jumps on load. */

export function Bar({ className }: { className: string }) {
  return (
    <span className={`block animate-pulse rounded bg-slate-800 ${className}`} aria-hidden="true" />
  );
}

/** Same shape as the loaded "This device" tab: six tiles and five reading lines. */
export function DeviceSkeleton() {
  const widths = ['w-2/3', 'w-1/2', 'w-3/5', 'w-2/5', 'w-1/2'];
  return (
    <div className="flex flex-col gap-3" data-testid="device-skeleton" aria-busy="true">
      <div className="grid grid-cols-3 gap-2">
        {Array.from({ length: 6 }, (_, i) => (
          <div
            key={i}
            className="flex flex-col gap-1.5 rounded-[10px] border border-line bg-well px-2.5 py-2"
          >
            <Bar className="h-2 w-12" />
            <Bar className="h-3 w-16" />
          </div>
        ))}
      </div>
      <div className="card rows">
        {widths.map((width, i) => (
          <div key={i} className="flex items-center gap-2.5 px-3 py-2.5">
            <Bar className="size-3.5 rounded" />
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
    <div className="flex flex-col gap-2" aria-busy="true">
      {counts.map((count, row) => (
        <div key={row} className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-2">
          <Bar className="mt-[5px] h-3 w-16" />
          <div className="flex flex-wrap gap-1">
            {Array.from({ length: count }, (_, i) => (
              <Bar
                key={i}
                className={`h-[1.375rem] rounded-full ${['w-24', 'w-16', 'w-20', 'w-14', 'w-28', 'w-16'][(i + row) % 6]}`}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
