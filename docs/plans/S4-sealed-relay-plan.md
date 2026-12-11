# S4 plan: sealed relay

Board card S4. S1 signaling, S2 direct transfer, and S3 crypto stand
done. Goal: where the direct WebRTC path fails (strict NAT, corporate
firewall, UDP blocked), the transfer still completes over a relay that
forwards sealed bytes only. Direct first, relay where direct fails.
The path that carried the transfer stands in state and stats output.

S3 already did the hard part: every frame seals with AES-GCM before it
touches any transport, so relayed bytes are ciphertext the relay
cannot read. S4 is transport and flow control, not new crypto.

## D-003 scoring: relay form

Five criteria, ten points each. Scored by Muse Spark, 11 Dec 2026.
Parent locks D-003; this plan recommends.

| Rank | Option | Trust (sealed) | Free-tier fit | Build cost | Speed | Proof value | Total /50 |
|---|---|---:|---:|---:|---:|---:|---:|
| 1 | (a) Edge relay in the Room Durable Object, sealed frames over the signaling WebSocket | 9 | 7 | 8 | 6 | 10 | **40** |
| 2 | (c) Cloudflare Realtime TURN service | 8 | 9 | 7 | 9 | 5 | 38 |
| 3 | (b) Self-hosted TURN server (coturn) | 8 | 3 | 4 | 9 | 6 | 30 |

Facts read 11 Dec 2026:

- Cloudflare Realtime TURN: first 1,000 GB of egress a month free,
  shared with the SFU, then $0.05 per GB with no published hard stop
  at the allowance. Per-allocation limits around 5–10 kpps and
  50–100 Mbps. TURN over UDP 3478/443 and TCP 3478/80.
  (developers.cloudflare.com/realtime/pricing and /calls/turn)
- Durable Objects on Workers Free: 100,000 requests a day and
  13,000 GB-seconds a day; incoming WebSocket messages bill 20:1, so
  the request quota allows roughly 2 million incoming frames a day.
  At 64 KiB a frame that is about 128 GiB of relayed chunks a day
  account-wide before requests run out. Duration: an awake object
  bills at 128 MB, so 13,000 GB-seconds is about 28 awake-hours a
  day; one active relay fits, many parallel relays share it. Over a
  free limit, operations fail until 00:00 UTC. No bill lands.
  (developers.cloudflare.com/durable-objects/platform/pricing)

Reasons, plainly:

- (b) coturn needs an always-on host with a public IP, TLS
  certificates, credential minting, and egress someone pays for.
  There is no free tier to stand on, and the work proves operations,
  not protocol engineering. It also fails the exact corporate case
  where only WSS on 443 leaves the network, unless TURN-over-TLS on
  443 is configured and maintained.
- (c) Cloudflare TURN is genuinely good: anycast, UDP and TCP, a
  large free allowance, and the peer code already accepts injected
  ICE servers. It loses on two counts. Trust: a TURN key and
  short-lived credentials enter the system, and overage past
  1,000 GB bills per GB with no published stop, against the free-only
  rule. Proof: the relay becomes a managed service; the shipped
  evidence shrinks to fallback logic. It stays the named upgrade if
  relay speed ever binds: add credentials minting in the Worker and
  pass `iceServers`, no protocol change.
- (a) The Room object already holds both sockets, the role rules,
  and the presence state. Relay mode forwards binary sealed frames
  to the other peer only, on the same socket, so no second
  connection and no new trust surface. WSS reaches networks that
  block UDP and TURN ports alike. Speed is the honest cost: TCP
  head-of-line blocking and one Durable Object hop, against UDP
  TURN. For a fallback path that only runs where direct fails, that
  trade stands. The free plan hard-stops instead of billing.

Recommendation: lock (a).

## Shape

```mermaid
sequenceDiagram
    participant S as Sender
    participant R as Room object (relay)
    participant V as Receiver
    Note over S,V: both in room over signaling socket (S1)
    S->>V: offer / ICE notes (direct attempt)
    Note over S,V: direct fails or times out
    S->>R: note: relay
    R->>V: note: relay
    V->>R: relay-credit consumed=0 (window opens)
    R->>S: relay-credit consumed=0
    Note over S,V: proof handshake, sealed manifest (S3)
    loop each sealed chunk, inside credit window
        S->>R: binary sealed frame
        R->>V: binary sealed frame, unchanged
        V->>R: relay-credit consumed=N (batched)
        R->>S: relay-credit consumed=N
    end
    Note over R: counters per direction, room byte cap,<br/>window enforced, nothing stored
```

## Wire rules

- One socket per peer, as S1. Text frames: signaling notes and relay
  control. Binary frames: relay data, forwarded unchanged to the
  other peer only.
- A binary frame carries a 1-byte tag from the client transport:
  `0` = text frame of the transfer protocol (proof hello/proof, clear
  error), `1` = binary frame (sealed manifest/chunk/done/complete).
  The room never parses past the tag; it does not need to.
- Frame cap: 256 KiB. A sealed 64 KiB chunk stands at 65,569 bytes
  plus tag; a sealed manifest can reach the 200,000-byte manifest cap
  plus seal overhead, so the relay cap must clear that. Oversize
  binary: error frame, not relayed.
- Binary before hello, or with no peer in the room: error frame, not
  relayed, nothing buffered. Role rules from S1 stand unchanged.
- Credit window: 4 MiB in flight per direction. The receiver grants
  by cumulative consumed count (`relay-credit`); the room applies the
  grant to its accounting and forwards it to the sender. The sender
  transport reports unacked bytes as `bufferedAmount`, so the S2
  backpressure marks (pause over 4 MiB, resume at 1 MiB, D-005) work
  unchanged. A sender that runs past window plus 1 MiB slack gets an
  error and a close (4003): a fast or broken sender cannot flood the
  room or the receiver.
- Byte counters per direction in the socket attachment, so they
  survive hibernation. Room cap: 8 GiB relayed per room across both
  directions; past it, error and close (4004). A 700 MB film fits
  eleven times over; an abuse loop dies in one room, not the account
  quota. Counters are the only relay state; no content, no history.
- Room dies when both sockets close, as S1. Counters die with it.

## Path selection

`connectTransport` in `src/p2p/relay/path.ts`:

- `forceRelay` skips the direct attempt (tests, and a future user
  toggle).
- Otherwise the S2 peer starts; a timer (default 10 s) and peer
  failure both end the direct attempt.
- Either side may propose relay with a `relay` note; the first
  proposal switches both sides. The side that proposed and the side
  that accepted run the same relay-open steps, so the race has one
  outcome.
- Relay stands ready for the receiver at once (it grants the first
  credit); for the sender when the first credit lands, which proves
  the receiver is on the relay.
- Result: `{ channel, path: 'direct' | 'relay', close }` plus an
  `onPath` callback. The channel satisfies `TransferChannel`, so
  `sendFiles` and `receiveFiles` run unchanged on either path.

## Files

| File | Job |
|---|---|
| `src/p2p/relay/protocol.ts` | Shared constants, frame tag wrap/unwrap, credit frame check, relay accountant (window, counters, cap). Pure; Worker and client share it |
| `src/p2p/relay/transport.ts` | `RelayTransport`: `TransferChannel` over a relay link, credit accounting, `bufferedamountlow` |
| `src/p2p/relay/path.ts` | Direct-first selection with timeout, relay note, fallback |
| `src/p2p/signaling/types.ts` | `relay` note type, `relay-credit` control frame, new error codes |
| `src/p2p/signaling/client.ts` | Binary send/receive and relay control on the same socket |
| `worker/src/room.ts` | Binary relay, credit interception, counters, caps |
| `worker/src/protocol.ts` | Re-export relay protocol pieces |
| `worker/tsconfig.json` | Include the shared relay protocol file |
| `tests/p2p-relay.test.ts` | Frame checks, accountant, transport loopback, path fallback with a fake peer |
| `e2e/relay-entry.ts`, `e2e/relay-e2e.mjs` | Forced-relay proof in Node against the local Worker |
| READMEs | `src/p2p/relay/README.md`, `src/p2p/README.md` path note |

Existing app screens, hooks, `functions/`, and root `wrangler.toml`
stand untouched.

## Tests and proof

- Unit: tag wrap/unwrap round-trip and rejection, credit frame
  validation, accountant window/slack/cap/monotonic-credit rules,
  transport loopback pair running a secure send/receive, path
  selection: direct success stays direct, fake peer failure falls
  back to relay, peer `relay` note switches a connecting side.
- End to end on this VM: local Worker, forced relay (no WebRTC data
  channel at all), crypto on, at least 128 MiB, SHA-256 match, live
  stats lines both sides, path reported as `relay`. Ciphertext proof:
  the e2e logs every frame handed to the Worker and asserts the file
  name and a plaintext marker planted in every chunk appear in none
  of them.
- All suites green: root tests, app typecheck, worker typecheck,
  lint.

## Proof line for the board

S4: Sealed relay. Room object forwards sealed frames where direct
fails, credit-window backpressure, room byte cap, direct-first path
selection with the path in state. Proof: tests pass; end-to-end
forced-relay transfer with crypto on and hash match, relay frames
checked ciphertext-only, 11 Dec 2026.
