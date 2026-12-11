# transfer

Chunked send and receive over the data channel or the sealed relay.
Board cards S2 and S5, shipped. The relay path stands in S4.

- `protocol.ts`: wire shapes. Manifest frame first (name, size, mime,
  chunk count per file), then binary chunks with an 8-byte header
  (file id, chunk index), then a done frame. Chunk payload 64 KiB,
  backpressure watermarks 4 MiB / 1 MiB, ack window 32 MiB, per
  D-005. Resume, ack, and restart frames stand here too.
- `sender.ts`: `sendFiles(channel, files, { onProgress })`. Pauses on
  `bufferedAmount` over the high-water mark; never queues a whole file
  into the channel buffer; reads slices one chunk at a time, so
  sender memory stands flat. `blobSource()` adapts a Blob or File.
  With `resume: true`, only missing chunks move and the ack window
  bounds unacked payload.
- `receiver.ts`: `receiveFiles(channel, { onProgress, onFile })`.
  Writes each chunk to the sink at its offset as it lands, verifies
  byte counts and SHA-256 at done, sends a complete frame the sender
  waits for, hands back Files or Blobs. Unknown ids and bytes past
  the manifest size abort the session. Names pass `sanitizeName`.
- `sink.ts`: streaming receiver sink. Routes in order: File System
  Access writable stream (Chrome, Edge; the user picks the save
  place from a gesture), OPFS writable stream (feature-detected),
  memory parts assembled to a Blob as last resort.
  `chooseSinkFactory({ code, handles })` picks the best route the
  browser holds. The sink stands injectable for tests.
- `ranges.ts`: received chunk ranges per file, merged index pairs.
  The same shape rides the sealed resume frame and the record.
- `resume-store.ts`: resume record per room code. IndexedDB in the
  browser, so reload and tab close keep it; memory store for tests.
  The secret never stands in the record.
- `stats.ts`: first-class transfer stats, both sides, about four
  events a second plus completion: bytes done, total, percent,
  current speed (smoothed), average speed, ETA, elapsed. Pass
  `onStats` to `sendFiles` or `receiveFiles`.

Resume, plainly: with `resume: true` on a secure session both
sides, a disconnect or reload keeps partials on disk and the record
in IndexedDB. Reconnect with the same room code and secret sends
have-ranges sealed after proof; only missing chunks move. Receiver
acks bound the sender. A resumed file that fails SHA-256 at done
discards its partial and restarts clean in the same session, once.

Platform limits, stated plainly:

- Safari holds no `showSaveFilePicker`. OPFS writable streams stand
  only in newer Safari; where they do not, the memory sink stands
  and receiver memory grows with file size, near a 1 GB wall.
- Firefox holds no File System Access picker. OPFS stands behind a
  runtime feature check; where `createWritable` is missing, the
  memory sink and its limit stand.
- A memory-sink partial does not survive reload. The receiver
  detects the short sink and resets those ranges instead of
  trusting them.
- File System Access needs a user gesture per save place, before
  the transfer. A lapsed handle permission throws on open; the
  caller falls back to OPFS or memory.
- Crypto rides the `secure: { secret, code }` option: mutual proof
  before the manifest, AES-GCM sealed frames, per-file SHA-256
  verified at done. Resume needs the secure session. Without it,
  S2 clear frames stand inside DTLS.
- One session moves its files one after another, in manifest order.
