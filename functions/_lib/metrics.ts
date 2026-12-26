/**
 * Aggregate daily metrics, stored in the existing CODES KV.
 *
 * One JSON value per UTC day under `metrics:day:YYYY-MM-DD`:
 *
 *   {
 *     "code":   { "created": 0, "downloaded": 0 },
 *     "direct": { "started": 0, "completed": 0 },
 *     "failures": {
 *       "code":   { "too_large": 0 },
 *       "direct": { "cannot_connect": 0 }
 *     }
 *   }
 *
 * Aggregate counts only. No file names, no codes, no sizes, no
 * user, device, referrer, or country data ever enters this shape.
 *
 * KV has no atomic increment, so a record is read-modify-write.
 * Two events in the same instant can lose one increment. Counts
 * stand indicative, not billing-grade. A Durable Object counter
 * is the upgrade path if exact counts ever matter.
 */

export type MetricMode = 'code' | 'direct';

export type MetricEvent =
  | 'code_created'
  | 'code_downloaded'
  | 'direct_started'
  | 'direct_completed'
  | 'failure';

/** Coarse failure reasons. The full allowlist; nothing free-form. */
export const FAILURE_REASONS = [
  // Code mode, recorded server side.
  'too_large',
  'invalid_or_expired',
  'server_error',
  // Direct mode, reported by the client from DirectErrorKind.
  'wrong_link',
  'peer_left',
  'room_busy',
  'unreachable',
  'cannot_connect',
  'insecure_context',
  'hash',
  'generic',
] as const;

export type FailureReason = (typeof FAILURE_REASONS)[number];

export function isFailureReason(value: unknown): value is FailureReason {
  return (
    typeof value === 'string' &&
    (FAILURE_REASONS as readonly string[]).includes(value)
  );
}

export interface DayMetrics {
  code: { created: number; downloaded: number };
  direct: { started: number; completed: number };
  failures: {
    code: Partial<Record<FailureReason, number>>;
    direct: Partial<Record<FailureReason, number>>;
  };
}

export function emptyDay(): DayMetrics {
  return {
    code: { created: 0, downloaded: 0 },
    direct: { started: 0, completed: 0 },
    failures: { code: {}, direct: {} },
  };
}

/** UTC day key. Daily totals read the same for every viewer. */
export function dayKey(now: Date = new Date()): string {
  return `metrics:day:${now.toISOString().slice(0, 10)}`;
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

/** Parse a stored day, dropping anything outside the known shape. */
export function parseDay(raw: string | null): DayMetrics {
  const day = emptyDay();
  if (raw === null) return day;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return day;
  }
  if (typeof parsed !== 'object' || parsed === null) return day;
  const record = parsed as Record<string, unknown>;
  const code = record.code as Record<string, unknown> | undefined;
  const direct = record.direct as Record<string, unknown> | undefined;
  day.code.created = count(code?.created);
  day.code.downloaded = count(code?.downloaded);
  day.direct.started = count(direct?.started);
  day.direct.completed = count(direct?.completed);
  const failures = record.failures as Record<string, unknown> | undefined;
  for (const mode of ['code', 'direct'] as const) {
    const reasons = failures?.[mode] as Record<string, unknown> | undefined;
    if (!reasons) continue;
    for (const reason of FAILURE_REASONS) {
      const n = count(reasons[reason]);
      if (n > 0) day.failures[mode][reason] = n;
    }
  }
  return day;
}

export function applyEvent(
  day: DayMetrics,
  event: MetricEvent,
  failure?: { mode: MetricMode; reason: FailureReason },
): DayMetrics {
  switch (event) {
    case 'code_created':
      day.code.created += 1;
      break;
    case 'code_downloaded':
      day.code.downloaded += 1;
      break;
    case 'direct_started':
      day.direct.started += 1;
      break;
    case 'direct_completed':
      day.direct.completed += 1;
      break;
    case 'failure':
      if (failure) {
        const bucket = day.failures[failure.mode];
        bucket[failure.reason] = (bucket[failure.reason] ?? 0) + 1;
      }
      break;
  }
  return day;
}

// Keep about thirteen months of daily totals, then KV expires them.
const RETENTION_SECONDS = 400 * 24 * 60 * 60;

interface MetricsEnv {
  CODES: KVNamespace;
}

/**
 * Record one event. Never throws: metrics must never fail a
 * transfer, an upload, or a download.
 */
export async function recordMetric(
  env: MetricsEnv,
  event: MetricEvent,
  failure?: { mode: MetricMode; reason: FailureReason },
  now: Date = new Date(),
): Promise<void> {
  try {
    const key = dayKey(now);
    const day = applyEvent(parseDay(await env.CODES.get(key)), event, failure);
    await env.CODES.put(key, JSON.stringify(day), {
      expirationTtl: RETENTION_SECONDS,
    });
  } catch {
    // ignore: a lost count beats a broken transfer
  }
}

/**
 * Fire a metric without holding the response where the runtime
 * allows it (waitUntil); otherwise await it. recordMetric never
 * rejects, so the background promise stands safe.
 */
export async function scheduleMetric(
  context: { env: MetricsEnv; waitUntil?: (promise: Promise<unknown>) => void },
  event: MetricEvent,
  failure?: { mode: MetricMode; reason: FailureReason },
): Promise<void> {
  const pending = recordMetric(context.env, event, failure);
  if (typeof context.waitUntil === 'function') {
    context.waitUntil(pending);
  } else {
    await pending;
  }
}

export interface MetricsReport {
  days: Array<{ date: string } & DayMetrics>;
  totals: DayMetrics;
}

/** Read the last `days` UTC days, oldest first, with summed totals. */
export async function readMetrics(
  env: MetricsEnv,
  days: number,
  now: Date = new Date(),
): Promise<MetricsReport> {
  const dates: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    dates.push(d.toISOString().slice(0, 10));
  }
  const stored = await Promise.all(
    dates.map(async (date) => {
      try {
        return parseDay(await env.CODES.get(`metrics:day:${date}`));
      } catch {
        return emptyDay();
      }
    }),
  );
  const totals = emptyDay();
  stored.forEach((day) => {
    totals.code.created += day.code.created;
    totals.code.downloaded += day.code.downloaded;
    totals.direct.started += day.direct.started;
    totals.direct.completed += day.direct.completed;
    for (const mode of ['code', 'direct'] as const) {
      for (const reason of FAILURE_REASONS) {
        const n = day.failures[mode][reason] ?? 0;
        if (n > 0) {
          totals.failures[mode][reason] =
            (totals.failures[mode][reason] ?? 0) + n;
        }
      }
    }
  });
  return {
    days: dates.map((date, i) => ({ date, ...stored[i] })),
    totals,
  };
}
