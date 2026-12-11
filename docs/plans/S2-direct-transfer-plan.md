# S2 plan: direct transfer

Board card S2. S1 signaling stands done: two browsers pair by room code and
swap offer, answer, and ice notes through `drop-signal`.
Goal: the two browsers open a WebRTC data channel and move files over it,
chunked, with backpressure and progress. Nothing is stored anywhere.

Out of scope, by board order: crypto and proof before names (S3), sealed
relay where the direct path fails (S4), resume and streaming to disk (S5).
Until S3, file names travel in the manifest in clear over the encrypted
data channel. The channel itself is DTLS-encrypted by WebRTC; the app-layer
secret work is S3.

## Shape

```mermaid
sequenceDiagram
    participant S as Sender browser
    participant R as Room object (drop-signal)
    participant V as Receiver browser
    S->>R: note offer (SDP)
    R->>V: note offer
    V->>R: note answer (SDP)
    R->>S: note answer
    S->>R: note ice (candidates)
    V->>R: note ice (candidates)
    Note over S,V: data channel opens, direct path
    S->>V: manifest frame (names, sizes, chunk counts)
    loop each file
        S->>V: binary chunks, 64 KiB, backpressure on bufferedAmount
        V-->>S: progress stays local, no ack frames in S2
    end
    S->>V: done frame
    Note over S,V: receiver verifies byte counts, hands back Blobs
```

## D-005 proposal: chunk and flow-control rules (flagged for lock)

D-005 is not locked yet. S2 implements this proposal; the lock can ratify
or amend it before S5 builds resume on top.

- Chunk payload: 64 KiB. Small enough for every browser's SCTP message
  handling without fragmentation surprises, large enough that frame
  overhead stays negligible (8 header bytes per 65,536).
- Binary chunk frame: 4-byte file id, 4-byte chunk index, then payload.
  The index costs nothing now and is what S5 resume will key on.
- Channel: one data channel, ordered and reliable (the WebRTC default).
  Order makes reassembly a byte count, not a sort.
- Backpressure: pause sending while `bufferedAmount` stands over a 4 MiB
  high-water mark; resume at a 1 MiB low-water mark via the
  `bufferedamountlow` event, with a short poll as fallback. The sender
  never queues a whole file into the channel buffer.
- No ack frames in S2. SCTP reliability plus the receiver's final byte
  count check carry correctness. Resume state (S5) will need receiver
  reports; that protocol addition belongs to D-005's lock.

## WarpDrop study: taken, changed, improved

Read `protocol/PROTOCOL.md` in BioHazard786/warpdrop (MIT) on 11 Dec 2026.
Patterns taken, code written fresh; no WarpDrop code copied.

Taken:

- Manifest first, files keyed by id, never by name. Control frames are
  JSON text, chunk bytes are raw binary, on one ordered reliable channel.
- Backpressure on `bufferedAmount` with high/low marks, sender reads in
  slices so the whole file never stands in memory on the send side.
- Boundary validation: size is a finite integer at least 0, at most
  10,000 files, names at most 255 bytes, manifest frame at most
  200,000 bytes, a binary frame outside a file or bytes beyond size is
  a protocol error. Their `sanitizeName` rule (last path segment,
  control characters stripped, Windows-illegal replaced, reserved
  names prefixed, never empty) stands in our receiver.
- Their Safari note: in-memory receive caps near 1 GB there. Same wall
  stands for our S2 receiver; see the memory limit below.

Changed, with reasons:

- Chunk size 64 KiB flat, against their `min(sctp.maxMessageSize,
  256 KiB)`. 64 KiB is their own fallback and the safe floor across
  browsers; the negotiated-size step can land with the D-005 lock once
  the Mac cross-device test gives real numbers.
- Watermarks 4 MiB / 1 MiB and no ack frames, against their 16/4 MiB
  plus a 32 MiB unacked window with an ack every 4 MiB written to the
  sink. Their window exists so backpressure reaches from the receiver's
  disk to the sender. S2's receiver sink is memory, so the channel
  buffer is the only queue that needs bounding. The ack window belongs
  with S5 streaming and resume, under the D-005 lock.
- No per-file request/file_start/file_end handshake. Theirs carries
  resume offsets and an xxhash64 per file. S2 sends files in manifest
  order and verifies byte counts; hash and resume land in S3/S5.

Improved, ours:

- Every chunk frame carries its file id and chunk index in an 8-byte
  header. Their chunks are bare bytes whose meaning comes from session
  state. Self-describing chunks make out-of-order and unknown-id
  detection trivial, and S5 resume and any future parallel lanes key
  on the index without a protocol break.
- Transfer stats are a first-class output (below). Their progress
  callback reports bytes per file; speed, ETA, and elapsed stand in
  their interface layer. Ours computes them in the transfer layer,
  both sides, so every surface shows the same numbers.

## Transfer stats

Both sides emit stats about four times a second plus once on
completion: bytes done, total bytes, percent, current speed (bytes per
second, exponential moving average), average speed, ETA, elapsed
duration. Sender bytes count net of the channel buffer, so speed
reads what stands on the wire, not what stands queued. The clock and
scheduler are injectable; unit tests drive a fake clock.

## Memory limit and the 700 MB test

The real test file after the build is about 700 MB, an MKV on the Mac.
The S2 receiver assembles parts in memory and hands back a Blob, so a
700 MB file costs the receiver tab roughly the file size in parts plus
the Blob, and more while hashing or saving. Chrome on the Mac may
survive it; Safari-class limits near 1 GB make it a coin flip, and a
phone tab will likely die. S2 does not promise the 700 MB test.

Before that test, S5 must land: stream chunks to disk where the
browser allows it (File System Access writable stream in Chrome,
OPFS fallback), so receiver memory stands near the watermark, not the
file size; plus the ack window above so a slow disk slows the sender.
The VM e2e uses the largest generated file that runs cleanly here and
reports the size honestly.

## Wire protocol (data channel)

Text frames are JSON control; binary frames are chunks.

| Frame | Shape | Meaning |
|---|---|---|
| manifest | `{type:'manifest', files:[{id,name,size,mime,chunks}]}` | First frame. Every file in the session |
| chunk | binary: u32 file id, u32 index, payload | File bytes, in index order per file |
| done | `{type:'done'}` | Sender sent every chunk of every file |
| complete | `{type:'complete'}` | Receiver verified byte counts; sender may close |
| error | `{type:'error', message}` | Either side aborts the session |

Receiver rules: a chunk for an unknown file id, an out-of-order index, or
bytes past the manifest size abort the session with an error. At `done`,
each file's received byte count must equal the manifest size, or the
session fails. The receiver then sends `complete`, and `sendFiles`
resolves only on that frame: closing on `done` alone tore the channel
down with bytes in flight at 192 MiB in the e2e (WarpDrop's shutdown
lesson, learned firsthand). Files arrive one after another in manifest
order; a zero-byte file has zero chunks and completes from the
manifest alone.

## Files touched

New files only, plus README updates in the two sections. The current app
stands untouched: no screens, hooks, `functions/`, or root `wrangler.toml`
change. No new app dependencies.

| File | Job |
|---|---|
| `docs/plans/S2-direct-transfer-plan.md` | This plan |
| `src/p2p/peer/peer.ts` | Peer connection wrapper: offer/answer/ice over S1 notes, data channel, state events |
| `src/p2p/peer/README.md` | Updated to match what shipped |
| `src/p2p/transfer/protocol.ts` | Frame shapes, chunk encode/decode, manifest build and validation |
| `src/p2p/transfer/sender.ts` | Chunked send with backpressure and progress |
| `src/p2p/transfer/receiver.ts` | Reassembly into Blobs, byte-count verification, progress |
| `src/p2p/transfer/stats.ts` | Stats emitter: percent, smoothed speed, average, ETA, elapsed |
| `src/p2p/transfer/README.md` | Updated, with S3/S5 limits stated |
| `tests/p2p-transfer-protocol.test.ts` | Chunk framing, manifest validation, chunk counts |
| `tests/p2p-transfer.test.ts` | Loopback send/receive over a fake channel pair, backpressure pause |
| `tests/p2p-peer.test.ts` | Offer/answer/ice note flow over a fake RTC factory |
| `tests/p2p-stats.test.ts` | Stats math with a fake clock: smoothing, ETA, elapsed |
| `e2e/package.json` | Scratch package for the proof only: puppeteer-core |
| `e2e/direct-transfer-e2e.mjs` | Two real browser peers, real signaling, hash-verified file |

## Peer wrapper design

- `createPeer({ role, notes, rtcFactory?, iceServers?, connectTimeoutMs? })`.
  Sender creates the data channel and the offer; receiver answers.
  ICE candidates flow both ways as `ice` notes; candidates that arrive
  before the remote description stand queued, then flush.
- `notes` is a small interface (`sendNote` plus `onNote` subscription), so
  the S1 client wires in through a note bus and tests drive it directly.
- `rtcFactory` is injectable; the default builds a real
  `RTCPeerConnection`. STUN defaults to public Google STUN only. No TURN:
  the relay is S4, and a failed direct path reports `failed` honestly.
- State events: `connecting`, `connected` (channel open), `failed`,
  `closed`. A connect timeout (30 s default) reports `failed` instead of
  hanging forever.

## Tests

- Unit, repo vitest: chunk frame round-trip and header validation,
  manifest build/validation (bad sizes, duplicate ids, chunk count
  mismatch), zero-byte and exact-multiple chunk counts, loopback transfer
  of multiple files over a fake channel pair with byte equality and
  progress, backpressure pause and resume against a fake channel whose
  buffer drains slowly, receiver aborts on unknown id / out-of-order /
  oversize, peer note flow with a fake RTC factory (offer sent, answer
  applied, ice queued then flushed, failed state on timeout).
- End to end on this VM: bundle `src/p2p` with esbuild, serve it to two
  headless Chrome pages (puppeteer-core in the `e2e/` scratch package,
  not an app dependency). Sender and receiver pair through the real
  signaling client and a local `drop-signal` room, open a real data
  channel, and transfer a large generated file plus a second small
  file. The file generates from a seed on both sides, so no giant
  payload crosses the test harness. Receiver SHA-256 must match. Live
  stats lines (percent, speed, ETA, elapsed) print during the
  transfer, not only a final summary. The script reruns on the Mac
  the same way, on the direct path.
- VM limit, found by running it: this VM blocks UDP entirely (send
  returns EPERM) and egress stands behind an HTTP proxy, so direct
  ICE cannot connect here and no public TURN server is reachable.
  The proof therefore forces a relay candidate through
  `e2e/turn-tcp.mjs`, a minimal local TURN-over-TCP stand-in: real
  WebRTC, DTLS, and SCTP, real signaling, only the ICE path differs.
  `E2E_TURN_TCP=1` selects it; the Mac run leaves it off.
- Largest clean file on this VM: 384 MiB (402,653,184 bytes) plus a
  12,345-byte second file, SHA-256 matching, about 5 MiB/s over the
  relay-TCP path. The script default stands at 256 MiB.
- App test, typecheck, and lint stay green. Worker untouched.

## Proof line for the board

S2: Direct transfer. Peer wrapper over RTCPeerConnection with injectable
factory, chunked send/receive with 64 KiB chunks and bufferedAmount
backpressure, manifest-first protocol, multi-file sessions, first-class
stats both sides. Proof: unit tests green in repo vitest; e2e script
pairs two real Chrome peers through local drop-signal and moves a
384 MiB generated file with matching SHA-256, live stats printing
during the transfer. VM UDP stands blocked, so the VM proof rides a
local TURN-TCP relay candidate; the direct path proof stands for the
Mac run. D-005 chunk rules implemented as proposed, flagged for lock.
