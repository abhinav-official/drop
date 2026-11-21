const SHARE_BASE = 'https://drop.zcurv.com/s/';

export function buildShareUrl(code: string): string {
  return `${SHARE_BASE}${code.toUpperCase()}`;
}

export function parseShareCode(search: string): string | null {
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
    const c = params.get('c');
    if (!c) return null;
    const code = c.trim().toUpperCase();
    if (code.length !== 6) return null;
    return code;
  } catch {
    return null;
  }
}