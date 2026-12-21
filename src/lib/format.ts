const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

function scaled(bytes: number): { value: number; unit: string } {
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return { value, unit: UNITS[unit] };
}

/**
 * One decimal below the line, whole numbers at and above it.
 * Rounding never leaves a stray decimal at the line: 9.96 at a
 * line of 10 reads "10", not "10.0".
 */
function rounded(value: number, line: number): string {
  if (value >= line) return `${Math.round(value)}`;
  const oneDecimal = Math.round(value * 10) / 10;
  return oneDecimal >= line ? `${Math.round(oneDecimal)}` : oneDecimal.toFixed(1);
}

/**
 * Size for live rows: one decimal under 100 MB ("82.9 MB"),
 * whole MB at and above it ("685 MB"); GB one decimal ("2.9 GB"). Exact byte
 * counts stay out; bytes read whole.
 */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) {
    return `${Math.max(0, Math.round(bytes || 0))} B`;
  }
  const { value, unit } = scaled(bytes);
  if (unit === 'GB' || unit === 'TB') return `${rounded(value, 100)} ${unit}`;
  if (bytes >= 100 * 1024 * 1024) return `${Math.round(value)} ${unit}`;
  return `${rounded(value, 100)} ${unit}`;
}

/**
 * "2.6 MB/s" under 10, "24 MB/s" at and above it.
 * Zero or unknown speed reads as a dash.
 */
export function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '—';
  if (bytesPerSecond < 1024) return `${Math.round(bytesPerSecond)} B/s`;
  const { value, unit } = scaled(bytesPerSecond);
  return `${rounded(value, 10)} ${unit}/s`;
}

/** "45s", "3m 53s", "1h 5m". Null ETA reads as a dash. */
export function formatEta(etaSeconds: number | null): string {
  if (etaSeconds === null || !Number.isFinite(etaSeconds)) return '—';
  return formatDuration(etaSeconds * 1000);
}

/** Elapsed duration: "0s", "45s", "3m 53s", "1h 5m". No fractional seconds. */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  return restMinutes ? `${hours}h ${restMinutes}m` : `${hours}h`;
}

/** Percent: one decimal under 10 ("9.6%"), whole above ("12%", "100%"). */
export function formatPercent(percent: number): string {
  const clamped = Math.min(100, Math.max(0, percent || 0));
  return `${rounded(clamped, 10)}%`;
}
