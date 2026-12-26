import { isValidCode } from '../../../_lib/code';
import { scheduleMetric } from '../../../_lib/metrics';

interface Env {
  FILES: R2Bucket;
  CODES: KVNamespace;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { params, env } = context;
  const code = String(params.code || '').toUpperCase();
  if (!isValidCode(code)) {
    await scheduleMetric(context, 'failure', { mode: 'code', reason: 'invalid_or_expired' });
    return new Response('Invalid code', { status: 400 });
  }
  const raw = await env.CODES.get(code);
  if (raw === null) {
    await scheduleMetric(context, 'failure', { mode: 'code', reason: 'invalid_or_expired' });
    return new Response('Not found', { status: 404 });
  }
  const meta = JSON.parse(raw) as { name: string; size: number; type: string };
  const obj = await env.FILES.get(code);
  if (obj === null) {
    await scheduleMetric(context, 'failure', { mode: 'code', reason: 'server_error' });
    return new Response('Not found', { status: 404 });
  }
  const headers = new Headers();
  headers.set('Content-Type', meta.type || 'application/octet-stream');
  headers.set('Content-Disposition', `attachment; filename="${encodeURIComponent(meta.name)}"`);
  headers.set('Content-Length', String(meta.size));
  // Download served. The server cannot see the last byte land,
  // so this counts a download handed out, not one finished.
  await scheduleMetric(context, 'code_downloaded');
  return new Response(obj.body, { status: 200, headers });
};

export const onRequest: PagesFunction<Env> = async () => {
  return new Response('Method not allowed', { status: 405 });
};