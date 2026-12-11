# S3 plan: crypto

Board card S3. S1 signaling and S2 direct transfer stand done.
Goal: keys from the fragment secret, mutual proof before file names move,
every frame authenticated and encrypted at the app layer, and an
end-to-end SHA-256 check per file. Wrong secret fails closed before any
manifest.

Hard constraint from the board: S4's sealed relay must forward bytes it
cannot read. The direct path already has DTLS from WebRTC, but a relay
that forwards data-channel bytes at the app layer would see plaintext
unless the app encrypts. So the crypto layer must seal frames itself,
independent of the transport. The same sealed frames then ride the
direct channel now and the relay in S4 unchanged.

## D-004 scoring: crypto layer

Five criteria, ten points each. Scored by Muse Spark, 11 Dec 2026.
Parent locks D-004; this plan recommends.

| Rank | Option | Security | Relay sealing fit | Browser support | Build cost | Proof value | Total /50 |
|---|---|---:|---:|---:|---:|---:|---:|
| 1 | (b) App-layer AES-GCM via WebCrypto, HKDF keys from the fragment secret | 9 | 10 | 9 | 7 | 9 | **44** |
| 2 | (c) Bundled library: libsodium.js (secretbox / XChaCha20-Poly1305) | 9 | 10 | 8 | 5 | 6 | 38 |
| 3 | (a) DTLS only, no app layer | 6 | 1 | 10 | 10 | 4 | 31 |

Reasons, plainly:

- (a) DTLS only is disqualified by the hard constraint, whatever its
  score. It also proves nothing about the secret: anyone who learns
  the 6-letter code could join the room and receive the manifest,
  because the secret would gate nothing. The D-001 promise ("the
  server sees a room number and ciphertext") would be false on the
  relay path.
- (c) libsodium.js is sound crypto and seals for the relay. It costs
  a WASM bundle in the app, an async init, and a dependency to audit
  and update. It also proves less: the interesting engineering here
  is the protocol around the cipher, and a library hides none of
  that work while adding weight.
- (b) WebCrypto is built into every target browser, hardware-backed
  AES-GCM on modern devices, no dependency, no bundle cost. Its one
  demand is a secure context (HTTPS or localhost), which drop
  already stands on. HKDF, HMAC, and AES-GCM are all native.

Recommendation: lock (b).

## Shape

```mermaid
sequenceDiagram
    participant S as Sender
    participant V as Receiver
    Note over S,V: data channel open (S2), or relay socket (S4)
    S->>V: hello (fresh nonce)
    V->>S: hello (fresh nonce)
    S->>V: proof = HMAC(proof key, role, code, both nonces)
    V->>S: proof = HMAC(proof key, role, code, both nonces)
    Note over S,V: each side verifies. Wrong secret stops here.<br/>No file name has moved.
    S->>V: sealed manifest (AES-GCM)
    loop each chunk
        S->>V: sealed chunk (counter nonce, header as AAD)
    end
    S->>V: sealed done (per-file SHA-256)
    Note over V: receiver hashes as chunks land,<br/>compares at done, aborts on mismatch
    V->>S: sealed complete
```

## Keys

- Input: the 16-byte fragment secret (D-001). It never leaves the
  device and is never sent in any frame.
- HKDF-SHA256, salt `drop-p2p-v1:<room code>`, so keys bind to this
  room as well as the secret. Distinct info labels per purpose and
  direction, so no key serves two jobs:
  - `drop-p2p-v1 proof sender` / `drop-p2p-v1 proof receiver`:
    HMAC-SHA256 keys for the mutual proof.
  - `drop-p2p-v1 enc sender` / `drop-p2p-v1 enc receiver`:
    AES-GCM 256 keys for frames sent by that role.
- Direction-separated encryption keys mean a frame reflected back at
  its sender cannot decrypt, and nonce counters never collide across
  directions.

## Proof before names

- On channel open both sides send `hello` with a fresh 16-byte nonce.
- Each side answers with `proof`: HMAC over the string
  `drop-p2p-v1 proof`, its role, the room code, its own nonce, and
  the peer nonce. Fresh nonces on both sides stop replay of an old
  proof into a new session.
- The sender sends no manifest until the receiver proof verifies.
  The receiver accepts no frame but hello/proof/error until the
  sender proof verifies; anything else aborts. A wrong secret fails
  the MAC check on both sides and the session ends with a clear
  error frame that carries no names and no secret material.
- Handshake timeout 15 s. Frames that arrive during the handshake
  (a fast sender's manifest) stand buffered and replay in order
  after proof, never before.

## Sealed frames

Every post-handshake frame is one binary frame:

| Field | Bytes | Notes |
|---|---|---|
| kind | 1 | 1 manifest, 2 chunk, 3 done, 4 complete, 5 error |
| counter | 8 | u64, starts at 0 per direction, +1 per frame |
| chunk header | 8, chunks only | u32 file id, u32 chunk index, in clear |
| ciphertext | rest | AES-GCM output, 16-byte tag included |

- Nonce: 4 zero bytes plus the 8-byte counter. Keys are
  direction-separated and a session key seals one session only, so
  a (key, nonce) pair never repeats. Counter uniqueness is a unit
  test, not a hope.
- AAD: kind, counter, and chunk header. Tampering with the routing
  header fails authentication exactly like tampering with payload.
- The receiver demands the exact next counter. A replayed, dropped,
  or reordered frame aborts the session. The channel is ordered and
  reliable, so strictness costs nothing and catches a relay that
  meddles.
- Overhead per chunk: 1 + 8 + 16 = 25 bytes on 65,536 payload bytes,
  about 0.04%. The chunk header already stood in S2.
- Manifest, done, complete, and error plaintexts are the same JSON
  shapes as S2, sealed. File names now travel encrypted even inside
  DTLS, and stay encrypted on the S4 relay.

## Checksum end to end

- Sender hashes each file incrementally (SHA-256) as it slices
  chunks, single pass, no re-read. The sealed `done` frame carries
  `{id, sha256}` per file.
- Receiver hashes each file incrementally as decrypted chunks land,
  compares at `done`, and sends `complete` only on a full match.
  A mismatch aborts with an error and no complete frame.
- WebCrypto `digest` is one-shot, so an incremental SHA-256 stands
  in `src/p2p/crypto/sha256.ts`, written fresh, tested against
  known vectors and against `crypto.subtle.digest`. It also serves
  S5 streaming, where the file never stands whole in memory.
- AES-GCM already authenticates every chunk; the file hash is the
  second, independent check the board asks for, and it survives
  any future transport change.

## Wiring

- `sendFiles` / `receiveFiles` gain an optional `secure:
  { secret, code }` option. Without it, S2 behavior stands byte for
  byte and existing tests pass unchanged. With it, the handshake
  runs first and every frame seals.
- The e2e path uses the secure session. The script also runs a
  wrong-secret receiver first and proves refusal before names move.

## Files touched

| File | Job |
|---|---|
| `docs/plans/S3-crypto-plan.md` | This plan, D-004 scoring |
| `src/p2p/crypto/keys.ts` | HKDF key derivation, labels, salt |
| `src/p2p/crypto/sha256.ts` | Incremental SHA-256 |
| `src/p2p/crypto/session.ts` | Handshake, proof, frame seal/open |
| `src/p2p/crypto/README.md` | Updated to match what shipped |
| `src/p2p/transfer/sender.ts` | Optional secure session, hash while slicing |
| `src/p2p/transfer/receiver.ts` | Optional secure session, hash while receiving |
| `src/p2p/transfer/README.md` | Limits updated |
| `tests/p2p-crypto.test.ts` | Key separation, proof, seal/open, tamper, nonce uniqueness, SHA-256 vectors |
| `tests/p2p-secure-transfer.test.ts` | Loopback secure transfer, wrong-secret refusal, tampered chunk abort |
| `e2e/entry.ts`, `e2e/direct-transfer-e2e.mjs` | Secure session on, wrong-secret scenario |

Existing app untouched. No new dependencies.

## Tests

- Unit: derived keys differ per label and per room code; proof
  accepts the right secret and rejects a wrong one; seal/open
  round-trip for manifest and chunk shapes; one flipped ciphertext
  byte, header byte, or counter byte aborts; counters never repeat
  across 1,000 sealed frames; SHA-256 matches published vectors and
  `subtle.digest` on random inputs, fed in odd slice sizes.
- Loopback: secure multi-file transfer byte for byte; wrong-secret
  receiver refused with no manifest frame ever sent (asserted on the
  wire frames the fake channel carried); tampered chunk in flight
  aborts the receiver.
- E2E on this VM: `E2E_TURN_TCP=1 npm run e2e` with crypto on, same
  file sizes, hash match, live stats lines. Wrong-secret scenario
  first. Report size, speed, and overhead against the S2 numbers
  (384 MiB at about 5 MiB/s over the relay-TCP stand-in).

## Proof line for the board

S3: Crypto. HKDF keys from the fragment secret, mutual HMAC proof
before file names move, AES-GCM sealed frames with counter nonces,
per-file SHA-256 verified at done. Proof: unit tests green; e2e with
crypto on moves the generated file with matching hash through the
local relay stand-in; wrong-secret receiver refused before any
manifest. D-004 scored in the S3 plan, (b) WebCrypto recommended.
