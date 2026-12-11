# S5 plan: resume and streaming to disk

Board card S5. Stands on D-005: 64 KiB chunks, 4/1 MiB watermarks,
ack window lands here with disk streaming.

The receiver must not hold the whole file in memory. The real test
file on the Mac is about 700 MB. A dropped connection must resume
from the bytes already on disk, not from zero.

## Design

### Streaming sink

Chunks write to a sink as they land, at their file offset. The sink
stands behind one interface, so tests drive a fake and the browser
picks the best route it holds:

| Order | Route | Where it stands |
|---|---|---|
| 1 | File System Access (`showSaveFilePicker`, writable stream) | Chrome and Edge. The user picks the save place; the handle can persist in IndexedDB for resume |
| 2 | OPFS (`navigator.storage.getDirectory`, writable stream) | Chrome, Edge, newer Safari and Firefox where `createWritable` stands. Feature-detected at runtime |
| 3 | Memory parts, assembled to a Blob at the end | Last resort. The S2 limit stands: receiver memory grows with file size |

Sink contract: `write(offset, payload)`, `read(start, end)`,
`size()`, `suspend()` (commit the partial file, keep it for resume),
`finish()` (commit, hand back a File or Blob where one stands),
`discard()` (remove the partial). FSA and OPFS writables write to a
swap file: `abort()` would throw the partial away, so suspend closes
the writable to commit, and resume reopens with `keepExistingData`.

Sender memory stands flat already: slices read one chunk at a time,
hashing incremental. On resume the sender still reads every slice
once to hash the whole file, but sends only missing chunks.

### Resume state

The receiver tracks received chunk ranges per file (merged index
ranges, not a bitmap on the wire) and persists a resume record:
room code, per file name, size, ranges, sink kind and reference.
Browser store is IndexedDB; tests inject a memory store. The secret
never stands in the record.

Flow on reconnect, same room code and secret:

```mermaid
sequenceDiagram
    participant S as Sender
    participant R as Receiver
    S->>R: proof handshake (S3)
    R->>S: sealed resume frame: have-ranges per file name and size
    S->>R: sealed manifest
    S->>R: sealed chunks, missing indexes only
    R->>S: sealed ack frames, cumulative received bytes
    S->>R: sealed done with SHA-256 per file
    R->>S: sealed complete, or restart for a hash-failed file
```

The resume frame rides after proof, before the manifest, because the
receiver knows its record from the room code alone. The sender
matches ranges to its files by name and size and validates them
against chunk counts; a range that does not fit stands ignored and
that file sends whole. Names in the resume frame stand sealed, so
the relay still sees ciphertext only.

Receiver chunk rules change under resume: any index not yet held
stands accepted and written at its offset; a duplicate index stands
ignored. Without resume, S2 order rules stand byte for byte.

### Ack window

The receiver acks cumulative received bytes per file every 4 MiB
received, on manifest, and at done. The sender tracks acked bytes:
stats read honest progress, `onAck` reports it, and sending pauses
while unacked payload stands over the ack window (32 MiB default,
the WarpDrop number from the S2 study) so a slow disk slows the
sender. The channel watermarks still bound the queue itself.

### Hash and restart

At done, every file verifies SHA-256. A file that resumed verifies
by streaming readback from the sink in slices, so the bytes on disk
are what get checked and memory stands flat. A resumed file that
fails hash discards its partial, clears its ranges, and asks for a
clean restart of that file in the same session (sealed restart
frame); the sender resends it whole, once. A second failure, or a
failure on a file that never resumed, aborts with a clear error.

### Disconnect

Channel close mid-transfer: the receiver suspends sinks (partial
commits to disk), persists the record, and rejects. The next
session with the same code and secret picks the record up. A page
reload stands the same way where the sink persists: OPFS and
IndexedDB survive reload; a memory sink does not, and the receiver
detects the short sink and resets those ranges instead of trusting
them.

## Files

| File | Job |
|---|---|
| `src/p2p/transfer/ranges.ts` | Chunk range tracking: add, has, missing, merge, serialize |
| `src/p2p/transfer/sink.ts` | Sink interface, memory / OPFS / File System Access sinks, route picker |
| `src/p2p/transfer/resume-store.ts` | Resume record, memory store, IndexedDB store |
| `src/p2p/transfer/protocol.ts` | Resume, ack, restart frame shapes and validation |
| `src/p2p/crypto/session.ts` | Frame kinds 6, 7, 8 for resume, ack, restart |
| `src/p2p/transfer/sender.ts` | Resume negotiation, missing-only send, ack window, restart resend |
| `src/p2p/transfer/receiver.ts` | Sink writing, ranges, persist, acks, readback hash, restart ask |
| `tests/p2p-ranges-sink.test.ts` | Ranges, sink writing, store round-trip |
| `tests/p2p-resume.test.ts` | Resume negotiation, ack flow, disconnect and resume, hash-fail restart |
| `e2e/resume-entry.ts`, `e2e/resume-e2e.mjs` | Kill-and-resume proof through the local relay |

Existing app untouched. Resume stands opt-in (`resume: true` with a
secure session) so S2 to S4 behavior holds where it stands off.

## Tests

Unit: range merge and missing computation, sink offset writing and
readback, store persistence shape, resume negotiation sends only
missing chunks, ack cadence and window pause, disconnect then
resume completes byte for byte, hash-fail on a resumed file restarts
clean, wrong ranges stand ignored.

E2E on this VM: at least 128 MiB through the sealed relay, crypto
on, receiver writing to a real file sink on disk, connection killed
mid-transfer, reconnect with the same code and secret, resume,
finish, SHA-256 match. The proof prints bytes resent against total
so only missing chunks moved, with live stats lines and a resumed
marker on both sides.

## Proof line for the board

S5: Resume and streaming. Receiver writes chunks to disk as they
land (File System Access, OPFS, memory last), ranges and record
persist, reconnect sends only missing chunks, ack window bounds
unacked bytes, resumed files verify by readback hash. Proof: tests
pass; end-to-end kill-and-resume with hash match and resent bytes
under total, on Muse's server.
