# signaling

Pairs two browsers by room code, then steps out.
Carries connection notes only: offers, answers, and address candidates.
Never carries file names or file bytes. Board card S1, decision D-001 and D-002.

Shipped in S1:

| File | Job |
|---|---|
| `types.ts` | Frame shapes and validation, shared with the Worker |
| `secret.ts` | 16-byte secret, share link with the secret in the fragment |
| `client.ts` | WebSocket client: role, notes, presence, clean close |

The server half stands in `worker/` at the repo root: the `drop-signal`
Worker, one Room object per code. Protocol: first frame declares role
sender or receiver, one of each per room, notes relayed to the other peer
only, type allowlist `offer` `answer` `ice` `bye` `relay`, 64 KB frame cap,
presence frames on join and leave. The secret is never a parameter of the
client, so it cannot leak into a frame. A typed code alone yields no
secret; P2P mode needs the full link.

S4 rides the same socket: binary frames carry sealed relay data and
`relay-credit` frames carry flow control. See `../relay/README.md`.
