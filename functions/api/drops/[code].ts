import { isValidCode } from '../../_lib/code';

interface Env {
  FILES: R2Bucket;
  CODES: KVNamespace;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { params, env } = context;
  const code = String(params.code || '').toUpperCase();
  if (!isValidCode(code)) {
    return new Response(JSON.stringify({ error: 'Invalid code' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }
  const raw = await env.CODES.get(code);
  if (raw === null) {
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
  }
  let payload = raw;
  try {
    const meta = JSON.parse(raw) as { createdAt?: number };
    if (typeof meta.createdAt === 'number') {
      const expiresAt = meta.createdAt + 24 * 60 * 60 * 1000;
      payload = JSON.stringify({ ...JSON.parse(raw), expiresAt });
    }
  } catch {
    // leave raw
  }
  return new Response(payload, { status: 200, headers: { 'Content-Type': 'application/json' } });
};

export const onRequest: PagesFunction<Env> = async () => {
  return new Response('Method not allowed', { status: 405 });
};