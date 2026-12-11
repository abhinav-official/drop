# D-001: Code shape

Locked 11 Dec 2026. Scored by Muse Spark, five criteria, ten points each.

```mermaid
flowchart TD
    Q{What does the receiver hold} --> A[A: Room number plus four secret words]
    Q --> B[B: 6-letter code, secret in the link fragment]
    Q --> C[C: 6-letter code plus typed secret words]
```

| Rank | Option | Security | Ease | Fit | Cost | Proof | Total /50 |
|---|---|---:|---:|---:|---:|---:|---:|
| 1 | B: 6-letter code, secret in link fragment | 9 | 9 | 10 | 9 | 9 | 46 |
| 2 | A: Room number plus four secret words | 10 | 7 | 6 | 9 | 8 | 40 |
| 3 | C: Code plus typed secret words | 10 | 5 | 7 | 9 | 7 | 38 |

## Lock

Option B. The 6-letter code stays. It names the room.
The secret rides in the link fragment, after the `#`. Browsers never send the fragment to a server.
The secret is 16 random bytes, written in the fragment as compact text.

Rules:

- The server sees the room code and ciphertext. It never sees the secret.
- A typed code alone opens R2 mode only. P2P mode needs the full link, because the secret lives in the fragment.
- Anyone who holds the full link holds the secret. That is the sharing act, stated plainly in the interface.
- Keys come from the secret on the device. That part stands in D-004.

Why not A: the four-word shape is WarpDrop's face. Option B keeps drop's own face and still keeps the secret off the server.
