# S1 plan: signaling

Board card S1. Decisions D-001 (code shape) and D-002 (signaling host) stand locked.
Goal: two browsers pair by room code, swap connection notes, and the endpoint steps out.
No file names, no secret, and no file bytes touch the server.

## Shape

```mermaid
sequenceDiagram
    participant S as Sender browser
    participant R as Room object (drop-signal)
    participant V as Receiver browser
    S->>R: WebSocket /room/ABC234, first frame role sender
    R-->>S: presence peer-absent
    V->>R: WebSocket /room/ABC234, first frame role receiver
    R-->>V: presence peer-present
    R-->>S: presence peer-joined
    S->>R: note offer
    R->>V: note offer (relayed, unchanged)
    V->>R: note answer
    R->>S: note answer (relayed, unchanged)
    S->>R: note ice
    R->>V: note ice (relayed, unchanged)
    V->>R: close
    R-->>S: presence peer-left
```

The secret never enters this picture. It rides in the share link fragment (D-001)
and stays on the two devices.

## Files touched

New files only. The current app stands untouched: no screens, hooks, `functions/`,
or root `wrangler.toml` change.

| File | Job |
|---|---|
| `docs/plans/S1-signaling-plan.md` | This plan |
| `worker/package.json` | Worker package: wrangler, typescript, workers types |
| `worker/wrangler.toml` | Name `drop-signal`, Durable Object class `Room`, SQLite migration |
| `worker/tsconfig.json` | Worker typecheck, separate from the app |
| `worker/src/index.ts` | Routes `GET /room/:code` to the Room object named by the code |
| `worker/src/room.ts` | The Room object: roles, note relay, presence, caps |
| `worker/src/protocol.ts` | Frame types and validation, shared shape with the client |
| `worker/e2e/signaling-e2e.mjs` | End-to-end proof script, reruns on the Mac |
| `src/p2p/signaling/types.ts` | Client frame types |
| `src/p2p/signaling/secret.ts` | Secret generation, share link build and parse |
| `src/p2p/signaling/client.ts` | WebSocket client: role, notes, presence, clean close |
| `src/p2p/signaling/README.md` | Updated to match what shipped |
| `tests/p2p-secret.test.ts` | Secret and link round-trip tests |
| `tests/p2p-notes.test.ts` | Note validation tests |

## Protocol notes

- One sender and one receiver per room. The first frame from a client declares
  its role: `{ "type": "hello", "role": "sender" }` or `"receiver"`.
- A second client with a taken role gets an error frame, then the socket closes.
  A note before hello gets the same treatment.
- Notes are JSON frames relayed to the other peer only, unchanged.
  Type allowlist: `offer`, `answer`, `ice`, `bye`. Anything else is refused
  with an error frame and is not relayed.
- Frame size cap: 64 KB. A larger frame gets an error frame and is not relayed.
  Connection notes sit far below this line; the cap stops abuse, not use.
- Presence frames: `peer-absent` or `peer-present` on join, `peer-joined`
  to the side already waiting, `peer-left` when the other side closes.
- The Room object uses the WebSocket Hibernation API with role tags, so an
  idle room costs nothing and roles survive hibernation.
- Room state dies when both sockets close. Nothing is stored: no names,
  no secret, no content, no history.
- Room code shape follows `src/lib/code.ts`: six characters from the drop
  alphabet. The Worker checks the shape before it names an object.
- Preview and production rooms stand apart by a room name prefix (D-002).
  The prefix comes from the `ROOM_PREFIX` variable; empty in production.

## Secret and link (client side)

- `generateSecret()` returns 16 random bytes from Web Crypto.
- The share link carries the code in the path and the secret in the fragment:
  `https://drop.zcurv.com/r/ABC234#<secret>`. Browsers never send the
  fragment to a server.
- `parseShareLink()` returns code and secret. A typed code alone yields no
  secret, so P2P mode stays shut and R2 mode stands as the path (D-001).

## Tests

- Unit, repo vitest: secret length and randomness shape, link build and parse
  round-trip, typed code yields no secret, bad links refused, note validation
  allowlist, size cap, and malformed frames refused.
- End to end on this VM: run the Worker with `wrangler dev --local`, drive two
  WebSocket clients that pair by room code and exchange offer, answer, and ice
  notes both ways. Prove a third client with a taken role is refused. Prove no
  frame on the wire contains the secret. Prove presence join and leave fire.
  The script stands in `worker/e2e/` so it reruns on the Mac.
- App typecheck and the existing test set must stay green.

## Proof line for the board

S1: Signaling. `drop-signal` Worker with one Room object per code, role-checked
note relay with allowlist and 64 KB cap, presence frames, client and secret
link code in `src/p2p/signaling/`. Proof: unit tests green in repo vitest;
e2e script pairs two clients locally, exchanges notes both ways, refuses a
taken role, and shows no secret on the wire.
