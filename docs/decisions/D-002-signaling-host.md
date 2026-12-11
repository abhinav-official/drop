# D-002: Signaling host

Locked 11 Dec 2026. Scored by Muse Spark, five criteria, ten points each.

```mermaid
flowchart TD
    Q{Where does pairing live} --> A[A: Separate Worker, one Durable Object per room]
    Q --> B[B: Pages Functions with KV polling]
    Q --> C[C: Pages Functions with D1 polling]
    Q --> D[D: Third-party signaling service]
```

| Rank | Option | Trust | Ease | Fit | Cost | Proof | Total /50 |
|---|---|---:|---:|---:|---:|---:|---:|
| 1 | A: Worker plus Durable Object per room | 9 | 8 | 7 | 9 | 10 | 43 |
| 2 | C: Pages Functions with D1 polling | 7 | 6 | 8 | 8 | 6 | 35 |
| 3 | B: Pages Functions with KV polling | 7 | 6 | 9 | 4 | 5 | 31 |
| 3 | D: Third-party signaling service | 4 | 8 | 7 | 10 | 2 | 31 |

## Lock

Option A. A small separate Worker, `drop-signal`, holds one Durable Object per room code.
Pages binds to it. A Pages project cannot define a Durable Object itself; it borrows one from a Worker.
The two browsers meet over WebSockets with the hibernation API, swap connection notes, then the endpoint steps out.

Facts the lock stands on, read 11 Dec 2026:

- Durable Objects run on the Workers Free plan with SQLite storage: 100,000 requests a day and 13,000 GB-seconds a day. Idle rooms that hibernate bill no duration.
- Signaling notes are small and short-lived. A room holds no file data and no secret.

Rules:

- The room object carries connection notes only. (The S4 sealed relay that later rode this object stands removed by D-007.)
- Room state dies with the room. No history, no accounts, no logs of content.
- Preview and production rooms stand apart by room name prefix.
