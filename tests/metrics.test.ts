/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect } from 'vitest';
import {
  applyEvent,
  dayKey,
  emptyDay,
  parseDay,
  readMetrics,
  recordMetric,
} from '../functions/_lib/metrics';
import { onRequestGet as getMetrics } from '../functions/api/metrics/index';
import { onRequestPost as postEvent } from '../functions/api/metrics/event';
import { onRequestPost as upload } from '../functions/api/drops/index';
import { onRequestGet as getFile } from '../functions/api/drops/[code]/file';

function createEnv() {
  const store = new Map<string, string>();
  const files = new Map<string, ArrayBuffer>();
  const env: any = {
    FILES: {
      put: async (key: string, value: ArrayBuffer) => { files.set(key, value); },
      get: async (key: string) => {
        const v = files.get(key);
        return v ? { body: v } : null;
      },
    },
    CODES: {
      get: async (key: string) => (store.has(key) ? store.get(key)! : null),
      put: async (key: string, value: string, _opts?: any) => { store.set(key, value); },
    },
    _store: store,
    _files: files,
  };
  return env;
}

function today(env: any) {
  return parseDay(env._store.get(dayKey()) ?? null);
}

describe('metrics day shape', () => {
  it('applies every event, split by mode', () => {
    const day = emptyDay();
    applyEvent(day, 'code_created');
    applyEvent(day, 'code_created');
    applyEvent(day, 'code_downloaded');
    applyEvent(day, 'direct_started');
    applyEvent(day, 'direct_completed');
    applyEvent(day, 'failure', { mode: 'code', reason: 'too_large' });
    applyEvent(day, 'failure', { mode: 'direct', reason: 'cannot_connect' });
    applyEvent(day, 'failure', { mode: 'direct', reason: 'cannot_connect' });
    expect(day).toEqual({
      code: { created: 2, downloaded: 1 },
      direct: { started: 1, completed: 1 },
      failures: {
        code: { too_large: 1 },
        direct: { cannot_connect: 2 },
      },
    });
  });

  it('parseDay drops unknown fields and bad values', () => {
    const day = parseDay(JSON.stringify({
      code: { created: 3, downloaded: -1, name: 'secret.txt' },
      direct: { started: 'many', completed: 2 },
      failures: { direct: { hash: 1, free_text: 9 }, code: { too_large: 1 } },
      user: 'someone',
    }));
    expect(day.code).toEqual({ created: 3, downloaded: 0 });
    expect(day.direct).toEqual({ started: 0, completed: 2 });
    expect(day.failures).toEqual({ code: { too_large: 1 }, direct: { hash: 1 } });
    expect(JSON.stringify(day)).not.toContain('secret');
    expect(parseDay('not json')).toEqual(emptyDay());
    expect(parseDay(null)).toEqual(emptyDay());
  });

  it('recordMetric writes one daily JSON key and never throws', async () => {
    const env = createEnv();
    await recordMetric(env, 'direct_started');
    await recordMetric(env, 'failure', { mode: 'direct', reason: 'peer_left' });
    expect([...env._store.keys()]).toEqual([dayKey()]);
    expect(today(env).direct.started).toBe(1);
    expect(today(env).failures.direct.peer_left).toBe(1);

    const broken: any = {
      CODES: {
        get: async () => { throw new Error('kv down'); },
        put: async () => { throw new Error('kv down'); },
      },
    };
    await expect(recordMetric(broken, 'code_created')).resolves.toBeUndefined();
  });

  it('readMetrics returns oldest first with summed totals', async () => {
    const env = createEnv();
    const now = new Date('2026-12-26T12:00:00Z');
    await recordMetric(env, 'code_created', undefined, new Date('2026-12-25T12:00:00Z'));
    await recordMetric(env, 'code_created', undefined, now);
    await recordMetric(env, 'direct_completed', undefined, now);
    const report = await readMetrics(env, 3, now);
    expect(report.days.map((d) => d.date)).toEqual([
      '2026-12-24', '2026-12-25', '2026-12-26',
    ]);
    expect(report.days[0].code.created).toBe(0);
    expect(report.totals.code.created).toBe(2);
    expect(report.totals.direct.completed).toBe(1);
  });
});

describe('GET /api/metrics', () => {
  it('defaults to 30 days, aggregates only, no-store', async () => {
    const env = createEnv();
    await recordMetric(env, 'code_downloaded');
    const req = new Request('http://localhost/api/metrics');
    const res = await getMetrics({ request: req, env, params: {} } as any);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const data = await res.json() as any;
    expect(data.days).toHaveLength(30);
    expect(data.totals.code.downloaded).toBe(1);
    expect(data.totals.direct).toEqual({ started: 0, completed: 0 });
  });

  it('rejects bad days values', async () => {
    const env = createEnv();
    for (const q of ['days=0', 'days=91', 'days=abc', 'days=-1', 'days=1.5']) {
      const req = new Request(`http://localhost/api/metrics?${q}`);
      const res = await getMetrics({ request: req, env, params: {} } as any);
      expect(res.status).toBe(400);
    }
    const ok = new Request('http://localhost/api/metrics?days=7');
    const res = await getMetrics({ request: ok, env, params: {} } as any);
    expect(((await res.json()) as any).days).toHaveLength(7);
  });
});

describe('POST /api/metrics/event', () => {
  function post(body: unknown, headers: Record<string, string> = {}) {
    return new Request('http://localhost/api/metrics/event', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...headers },
    });
  }

  it('accepts allowlisted direct events', async () => {
    const env = createEnv();
    for (const body of [
      { event: 'direct_started' },
      { event: 'direct_completed' },
      { event: 'direct_failed', reason: 'cannot_connect' },
    ]) {
      const res = await postEvent({ request: post(body), env, params: {} } as any);
      expect(res.status).toBe(204);
    }
    const day = today(env);
    expect(day.direct).toEqual({ started: 1, completed: 1 });
    expect(day.failures.direct.cannot_connect).toBe(1);
    expect(day.code).toEqual({ created: 0, downloaded: 0 });
  });

  it('rejects code events, extra fields, and bad reasons', async () => {
    const env = createEnv();
    const bad: unknown[] = [
      { event: 'code_created' },
      { event: 'code_downloaded' },
      { event: 'direct_started', name: 'secret.txt' },
      { event: 'direct_started', code: 'ABCDEF' },
      { event: 'direct_failed' },
      { event: 'direct_failed', reason: 'too_large' },
      { event: 'direct_failed', reason: 'user typed this' },
      { event: 'direct_failed', reason: 'hash', size: 10 },
      { event: 'link_copied' },
      'not json',
      '',
      JSON.stringify({ event: 'direct_started', pad: 'x'.repeat(300) }),
    ];
    for (const body of bad) {
      const res = await postEvent({ request: post(body), env, params: {} } as any);
      expect(res.status).toBeGreaterThanOrEqual(400);
    }
    expect(today(env)).toEqual(emptyDay());
  });

  it('rejects cross-origin and non-JSON', async () => {
    const env = createEnv();
    const cross = post({ event: 'direct_started' }, { Origin: 'https://evil.example' });
    expect((await postEvent({ request: cross, env, params: {} } as any)).status).toBe(403);
    const same = post({ event: 'direct_started' }, { Origin: 'http://localhost' });
    expect((await postEvent({ request: same, env, params: {} } as any)).status).toBe(204);
    const plain = new Request('http://localhost/api/metrics/event', {
      method: 'POST',
      body: '{"event":"direct_started"}',
      headers: { 'Content-Type': 'text/plain' },
    });
    expect((await postEvent({ request: plain, env, params: {} } as any)).status).toBe(415);
    expect(today(env).direct.started).toBe(1);
  });
});

describe('code mode server-side metrics', () => {
  it('upload counts code_created; download counts code_downloaded', async () => {
    const env = createEnv();
    const req = new Request('http://localhost/api/drops', {
      method: 'POST',
      body: new Blob(['hello'], { type: 'text/plain' }),
      headers: { 'Content-Type': 'text/plain', 'X-File-Name': 'hello.txt', 'Content-Length': '5' },
    });
    const res = await upload({ request: req, env, params: {} } as any);
    expect(res.status).toBe(200);
    const { code } = await res.json() as { code: string };
    expect(today(env).code.created).toBe(1);
    // The public counter keeps its own key, untouched by metrics.
    expect(env._store.get('stats:transfers')).toBe('1');

    const dl = new Request(`http://localhost/api/drops/${code}/file`);
    const fileRes = await getFile({ request: dl, env, params: { code } } as any);
    expect(fileRes.status).toBe(200);
    expect(today(env).code.downloaded).toBe(1);
    expect(today(env).direct).toEqual({ started: 0, completed: 0 });
  });

  it('too-large upload and bad download count coarse failures', async () => {
    const env = createEnv();
    const big = new Request('http://localhost/api/drops', {
      method: 'POST',
      body: new Blob(['x']),
      headers: { 'Content-Length': String(200 * 1024 * 1024) },
    });
    expect((await upload({ request: big, env, params: {} } as any)).status).toBe(413);
    const missing = new Request('http://localhost/api/drops/ABCDEF/file');
    expect((await getFile({ request: missing, env, params: { code: 'ABCDEF' } } as any)).status).toBe(404);
    const day = today(env);
    expect(day.failures.code.too_large).toBe(1);
    expect(day.failures.code.invalid_or_expired).toBe(1);
    expect(day.code).toEqual({ created: 0, downloaded: 0 });
  });
});
