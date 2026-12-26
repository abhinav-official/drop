# Metrics

Aggregate daily totals in the existing `CODES` KV. One JSON value
per UTC day, key `metrics:day:YYYY-MM-DD`, kept about 400 days.

| Count | Where it fires |
|---|---|
| `code.created` | Upload stored, code issued (server) |
| `code.downloaded` | File handed out by the download route (server) |
| `direct.started` | Sender starts a Direct session (client) |
| `direct.completed` | Sender sees the transfer complete (client) |
| `failures.code.*` | `too_large`, `invalid_or_expired`, `server_error` (server) |
| `failures.direct.*` | Coarse `DirectErrorKind`, snake_case (client) |

The Direct funnel is sender-reported, so one transfer counts once.
The receiver reports only `wrong_link` and `insecure_context`
failures, which the sender cannot see. Cancel and decline never
count as failures.

Nothing else is stored: no file name, code, size, user, device,
referrer, or country. The client event route
(`POST /api/metrics/event`) takes a strict allowlist and rejects
any extra field. Code counts cannot be reported by a client.

## Report

`GET /api/metrics?days=30` (1 to 90) returns daily totals, oldest
first, plus summed totals. It is public by choice: aggregates
only, and the home page already shows a public transfer count.
Gate the route with Cloudflare Access or a secret env var if
totals ever need to go private.

## Limits, stated plain

- KV has no atomic increment. Recording is read-modify-write, so
  simultaneous events can lose an increment. Counts are
  indicative, not billing-grade.
- Client-reported Direct events can be spoofed by a script. No
  caller identity is stored, so there is no per-person rate limit
  in app code. A Cloudflare rate-limiting rule on
  `/api/metrics/event` is the fix if abuse shows up.
- `code.downloaded` counts a download handed out. The server
  cannot see the last byte land, and a bot fetching a live link
  counts too.
- Each event costs one KV read plus one KV write. Uploads already
  write the code metadata and the public counter, so a Code
  transfer now costs about four KV writes end to end. Free-tier
  KV write limits are the first wall at scale, same as before.
