import {
  isFailureReason,
  scheduleMetric,
  type FailureReason,
} from '../../_lib/metrics';

interface Env {
  CODES: KVNamespace;
}

/**
 * POST /api/metrics/event
 *
 * Client-reported Direct events only. Code mode counts server side
 * in the upload and download handlers, so this route cannot inflate
 * them. Strict allowlist:
 *
 *   { "event": "direct_started" }
 *   { "event": "direct_completed" }
 *   { "event": "direct_failed", "reason": "<allowlisted reason>" }
 *
 * Any extra field (a name, a code, a size) rejects the whole event.
 * Nothing about the caller is stored: no IP, no user agent, no
 * referrer, no country, no device.
 *
 * Abuse note: with no caller identity stored, this route cannot
 * rate-limit per person in app code, and a script can inflate
 * Direct counts. Counts stand indicative. If abuse shows up, add a
 * Cloudflare rate-limiting rule on this path; that needs no code
 * and stores nothing here.
 */

const CLIENT_EVENTS = ['direct_started', 'direct_completed', 'direct_failed'] as const;
type ClientEvent = (typeof CLIENT_EVENTS)[number];

// Direct failure reasons the client may report. Code-mode reasons
// (too_large, invalid_or_expired, server_error) stay server side.
const CLIENT_REASONS: readonly FailureReason[] = [
  'wrong_link',
  'peer_left',
  'room_busy',
  'unreachable',
  'cannot_connect',
  'insecure_context',
  'hash',
  'generic',
];

const MAX_BODY_BYTES = 256;

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request } = context;

  // Same-origin only where the browser sends an Origin. A missing
  // Origin (curl, scripts) still passes; see the abuse note above.
  const origin = request.headers.get('Origin');
  if (origin !== null) {
    let originHost = '';
    try {
      originHost = new URL(origin).host;
    } catch {
      return json({ error: 'Bad origin' }, 403);
    }
    if (originHost !== new URL(request.url).host) {
      return json({ error: 'Bad origin' }, 403);
    }
  }

  const contentType = request.headers.get('Content-Type') || '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return json({ error: 'Expected JSON' }, 415);
  }

  const text = await request.text();
  if (text.length === 0 || text.length > MAX_BODY_BYTES) {
    return json({ error: 'Bad body' }, 400);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return json({ error: 'Bad body' }, 400);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return json({ error: 'Bad body' }, 400);
  }
  const body = parsed as Record<string, unknown>;
  const keys = Object.keys(body);
  const event = body.event;
  if (
    typeof event !== 'string' ||
    !(CLIENT_EVENTS as readonly string[]).includes(event)
  ) {
    return json({ error: 'Unknown event' }, 400);
  }

  if (event === 'direct_failed') {
    if (
      keys.length !== 2 ||
      !isFailureReason(body.reason) ||
      !CLIENT_REASONS.includes(body.reason)
    ) {
      return json({ error: 'Bad reason' }, 400);
    }
    await scheduleMetric(context, 'failure', {
      mode: 'direct',
      reason: body.reason,
    });
  } else {
    if (keys.length !== 1) {
      return json({ error: 'Unexpected fields' }, 400);
    }
    await scheduleMetric(context, event as Exclude<ClientEvent, 'direct_failed'>);
  }
  return new Response(null, { status: 204 });
};

export const onRequest: PagesFunction<Env> = async () => {
  return new Response('Method not allowed', { status: 405 });
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
