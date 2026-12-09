export function formatMs(ms: number): string {
  const safe = Math.max(0, ms);
  return `${(safe / 1000).toFixed(3)}s`;
}

export function formatLimitSeconds(ms: number): string {
  const safe = Math.max(0, ms);
  const secs = safe / 1000;
  const rounded = Math.round(secs);
  if (Math.abs(secs - rounded) < 1e-6) {
    return `${rounded}s`;
  }
  return `${Number(secs.toFixed(1))}s`;
}
