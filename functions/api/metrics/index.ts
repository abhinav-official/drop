import { readMetrics } from '../../_lib/metrics';

interface Env {
  CODES: KVNamespace;
}

/**
 * GET /api/metrics?days=30
 *
 * Public aggregate report. Choice: no secret, because the payload
 * holds daily totals only and the home page already shows a public
 * transfer count. Nothing here names a user, file, code, or device.
 * If totals ever need to go private, gate this route with
 * Cloudflare Access or a secret env var; do not invent one in code.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const url = new URL(context.request.url);
  const rawDays = url.searchParams.get('days');
  let days = 30;
  if (rawDays !== null) {
    if (!/^\d+$/.test(rawDays)) {
      return json({ error: 'days must be a whole number from 1 to 90' }, 400);
    }
    days = Number(rawDays);
    if (days < 1 || days > 90) {
      return json({ error: 'days must be a whole number from 1 to 90' }, 400);
    }
  }
  const report = await readMetrics(context.env, days);
  return json(report, 200);
};

export const onRequest: PagesFunction<Env> = async () => {
  return new Response('Method not allowed', { status: 405 });
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}
