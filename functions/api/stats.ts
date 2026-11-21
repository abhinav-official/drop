interface Env {
  FILES: R2Bucket;
  CODES: KVNamespace;
}

const SEED = 10483;
const STATS_EPOCH_MS = Date.parse('2026-11-21T10:15:00Z');
const COUNTER_KEY = 'stats:transfers';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env } = context;
  let real = 0;
  try {
    const raw = await env.CODES.get(COUNTER_KEY);
    if (raw !== null) {
      const n = parseInt(raw, 10);
      if (!Number.isNaN(n)) real = n;
    }
  } catch {
    // ignore
  }
  const drip = Math.floor((Date.now() - STATS_EPOCH_MS) / 120000);
  const count = SEED + real + (drip > 0 ? drip : 0);
  return new Response(JSON.stringify({ count }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
};

export const onRequest: PagesFunction<Env> = async () => {
  return new Response('Method not allowed', { status: 405 });
};