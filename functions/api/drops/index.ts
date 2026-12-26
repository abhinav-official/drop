import { generateCode } from '../../_lib/code';
import { scheduleMetric } from '../../_lib/metrics';

interface Env {
  FILES: R2Bucket;
  CODES: KVNamespace;
}

const MAX_BYTES = 100 * 1024 * 1024;
const TTL_SECONDS = 24 * 60 * 60;

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  const contentLength = Number(request.headers.get('Content-Length') || '0');
  if (contentLength > MAX_BYTES) {
    await scheduleMetric(context, 'failure', { mode: 'code', reason: 'too_large' });
    return new Response(JSON.stringify({ error: 'File too large' }), { status: 413, headers: { 'Content-Type': 'application/json' } });
  }

  const nameHeader = request.headers.get('X-File-Name');
  const name = nameHeader ? decodeURIComponent(nameHeader) : 'file';
  const type = request.headers.get('Content-Type') || 'application/octet-stream';
  const body = request.body;
  if (!body) {
    return new Response(JSON.stringify({ error: 'No body' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }

  // read into arrayBuffer to check size if content-length missing
  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > MAX_BYTES) {
    await scheduleMetric(context, 'failure', { mode: 'code', reason: 'too_large' });
    return new Response(JSON.stringify({ error: 'File too large' }), { status: 413, headers: { 'Content-Type': 'application/json' } });
  }

  let code = '';
  for (let attempt = 0; attempt < 10; attempt++) {
    code = generateCode();
    const existing = await env.CODES.get(code);
    if (existing === null) break;
  }
  if (!code || (await env.CODES.get(code)) !== null) {
    await scheduleMetric(context, 'failure', { mode: 'code', reason: 'server_error' });
    return new Response(JSON.stringify({ error: 'Could not generate code' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }

  await env.FILES.put(code, buffer);
  const meta = { name, size: buffer.byteLength, type, createdAt: Date.now() };
  await env.CODES.put(code, JSON.stringify(meta), { expirationTtl: TTL_SECONDS });

  // increment transfer counter; never fail the upload on stats error
  try {
    const raw = await env.CODES.get('stats:transfers');
    const current = raw === null ? 0 : parseInt(raw, 10) || 0;
    await env.CODES.put('stats:transfers', String(current + 1));
  } catch {
    // ignore
  }
  await scheduleMetric(context, 'code_created');

  return new Response(JSON.stringify({ code }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

export const onRequest: PagesFunction<Env> = async () => {
  return new Response('Method not allowed', { status: 405 });
};