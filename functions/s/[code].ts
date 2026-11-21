import { isValidCode } from '../_lib/code';

interface Env {
  FILES: R2Bucket;
  CODES: KVNamespace;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { params, env } = context;
  const code = String(params.code || '').toUpperCase();
  let title = 'drop';
  let description = 'Send any file with a 6-letter code.';

  if (isValidCode(code)) {
    try {
      const raw = await env.CODES.get(code);
      if (raw !== null) {
        const meta = JSON.parse(raw) as { name?: string; size?: number };
        if (meta.name) title = meta.name;
        if (typeof meta.size === 'number') {
          description = `${formatSize(meta.size)} · Sent with drop, deletes itself in 24 hours`;
        } else {
          description = 'Sent with drop, deletes itself in 24 hours';
        }
      }
    } catch {
      // fall back to generic
    }
  }

  const redirect = `/?c=${encodeURIComponent(code)}`;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(title)}</title>
<meta property="og:title" content="${escapeHtml(title)}" />
<meta property="og:description" content="${escapeHtml(description)}" />
<meta property="og:image" content="https://drop.zcurv.com/og.png" />
<meta property="og:type" content="website" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${escapeHtml(title)}" />
<meta name="twitter:description" content="${escapeHtml(description)}" />
<meta name="twitter:image" content="https://drop.zcurv.com/og.png" />
<meta http-equiv="refresh" content="0; url=${escapeHtml(redirect)}" />
</head>
<body>
  <p>Opening your file… <a href="${escapeHtml(redirect)}">Open</a></p>
  <script>window.location.replace(${JSON.stringify(redirect)});</script>
</body>
</html>`;

  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
};

export const onRequest: PagesFunction<Env> = async () => {
  return new Response('Method not allowed', { status: 405 });
};