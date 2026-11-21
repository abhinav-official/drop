/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect } from 'vitest';
import { onRequestPost } from '../functions/api/drops/index';
import { onRequestGet as getMeta } from '../functions/api/drops/[code]';
import { onRequestGet as getFile } from '../functions/api/drops/[code]/file';
import { onRequestGet as getStats } from '../functions/api/stats';

function createEnv() {
  const store = new Map<string, string>();
  const files = new Map<string, ArrayBuffer>();
  const env: any = {
    FILES: {
      put: async (key: string, value: ArrayBuffer) => { files.set(key, value); },
      get: async (key: string) => {
        const v = files.get(key);
        if (!v) return null;
        return { body: v };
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

describe('upload handler', () => {
  it('stores file and returns a 6-char code', async () => {
    const env = createEnv();
    const req = new Request('http://localhost/api/drops', {
      method: 'POST',
      body: new Blob(['hello'], { type: 'text/plain' }),
      headers: { 'Content-Type': 'text/plain', 'X-File-Name': 'hello.txt', 'Content-Length': '5' },
    });
    const res = await onRequestPost({ request: req, env, params: {} } as any);
    expect(res.status).toBe(200);
    const data = await res.json() as { code: string };
    expect(data.code).toHaveLength(6);
    const meta = JSON.parse(env._store.get(data.code));
    expect(meta.name).toBe('hello.txt');
    expect(meta.size).toBe(5);
    expect(meta.type).toBe('text/plain');
    expect(env._files.has(data.code)).toBe(true);
    expect(env._store.get('stats:transfers')).toBe('1');
  });

  it('rejects too-large via Content-Length', async () => {
    const env = createEnv();
    const req = new Request('http://localhost/api/drops', {
      method: 'POST',
      body: new Blob(['x']),
      headers: { 'Content-Length': String(200 * 1024 * 1024) },
    });
    const res = await onRequestPost({ request: req, env, params: {} } as any);
    expect(res.status).toBe(413);
  });

  it('rejects too-large body', async () => {
    const env = createEnv();
    // 101 MB
    const big = new Uint8Array(101 * 1024 * 1024);
    const req = new Request('http://localhost/api/drops', {
      method: 'POST',
      body: new Blob([big]),
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    const res = await onRequestPost({ request: req, env, params: {} } as any);
    expect(res.status).toBe(413);
  });
});

describe('metadata handler', () => {
  it('returns 404 for unknown code', async () => {
    const env = createEnv();
    const req = new Request('http://localhost/api/drops/AAAAAA');
    const res = await getMeta({ request: req, env, params: { code: 'AAAAAA' } } as any);
    expect(res.status).toBe(404);
  });

  it('returns 400 for invalid code', async () => {
    const env = createEnv();
    const req = new Request('http://localhost/api/drops/123');
    const res = await getMeta({ request: req, env, params: { code: '123' } } as any);
    expect(res.status).toBe(400);
  });

  it('returns stored metadata', async () => {
    const env = createEnv();
    env._store.set('ABCDEF', JSON.stringify({ name: 'a.txt', size: 3, type: 'text/plain' }));
    const req = new Request('http://localhost/api/drops/ABCDEF');
    const res = await getMeta({ request: req, env, params: { code: 'ABCDEF' } } as any);
    expect(res.status).toBe(200);
    const data = await res.json() as { name: string };
    expect(data.name).toBe('a.txt');
  });

  it('adds expiresAt when createdAt present', async () => {
    const env = createEnv();
    const createdAt = 1700000000000;
    env._store.set('ABCDEF', JSON.stringify({ name: 'a.txt', size: 3, type: 'text/plain', createdAt }));
    const req = new Request('http://localhost/api/drops/ABCDEF');
    const res = await getMeta({ request: req, env, params: { code: 'ABCDEF' } } as any);
    const data = await res.json() as { expiresAt?: number };
    expect(data.expiresAt).toBe(createdAt + 24 * 60 * 60 * 1000);
  });

  it('omits expiresAt when createdAt missing', async () => {
    const env = createEnv();
    env._store.set('ABCDEF', JSON.stringify({ name: 'a.txt', size: 3, type: 'text/plain' }));
    const req = new Request('http://localhost/api/drops/ABCDEF');
    const res = await getMeta({ request: req, env, params: { code: 'ABCDEF' } } as any);
    const data = await res.json() as { expiresAt?: number };
    expect(data.expiresAt).toBeUndefined();
  });
});

describe('file handler', () => {
  it('streams file with original name', async () => {
    const env = createEnv();
    const buf = new TextEncoder().encode('hi').buffer;
    env._store.set('ABCDEF', JSON.stringify({ name: 'a.txt', size: 2, type: 'text/plain' }));
    env._files.set('ABCDEF', buf);
    const req = new Request('http://localhost/api/drops/ABCDEF/file');
    const res = await getFile({ request: req, env, params: { code: 'ABCDEF' } } as any);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Disposition')).toContain('a.txt');
    const text = await res.text();
    expect(text).toBe('hi');
  });

  it('returns 404 when missing', async () => {
    const env = createEnv();
    const req = new Request('http://localhost/api/drops/ABCDEF/file');
    const res = await getFile({ request: req, env, params: { code: 'ABCDEF' } } as any);
    expect(res.status).toBe(404);
  });
});

describe('stats handler', () => {
  it('returns shape with no-store and count >= seed + stored counter', async () => {
    const env = createEnv();
    env._store.set('stats:transfers', '3');
    const req = new Request('http://localhost/api/stats');
    const res = await getStats({ request: req, env, params: {} } as any);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const data = await res.json() as { count: number };
    expect(typeof data.count).toBe('number');
    const drip = Math.floor((Date.now() - Date.parse('2026-11-21T10:15:00Z')) / 120000);
    const minDrip = drip > 0 ? drip : 0;
    expect(data.count).toBeGreaterThanOrEqual(10483 + 3 + minDrip);
  });
});