/** `1:05.4`: minutes, seconds and tenths, for frame times and contact-sheet labels. */
export function formatClock(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const whole = Math.floor(safe);
  const tenths = Math.floor((safe - whole) * 10);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${String(s).padStart(2, '0')}.${tenths}`;
}
