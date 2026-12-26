import type { DirectErrorKind } from '../p2p/app-session';

/**
 * Fire-and-forget Direct metrics. Sends the event name only, plus a
 * coarse failure reason. No file name, code, size, or identity.
 * A failed report stays silent; metrics never block a transfer.
 *
 * The Direct funnel is sender-reported: started and completed fire
 * once from the sender, so one transfer counts once. The receiver
 * reports only wrong-link and insecure-context failures, which the
 * sender cannot see.
 */
export type DirectMetricEvent =
  | 'direct_started'
  | 'direct_completed'
  | 'direct_failed';

export function reportDirectMetric(
  event: DirectMetricEvent,
  reason?: DirectErrorKind,
): void {
  try {
    const body =
      event === 'direct_failed'
        ? { event, reason: (reason ?? 'generic').replace(/-/g, '_') }
        : { event };
    void fetch('/api/metrics/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // ignore
  }
}
