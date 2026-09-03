/** The mark from public/favicon.svg, inlined so it renders before any asset loads. */
export function Brand({ className = 'size-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="7" fill="#0f172a" />
      <path
        d="M9 11h9l-3-3m3 3-3 3M23 21h-9l3-3m-3 3 3 3"
        fill="none"
        stroke="#38bdf8"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
