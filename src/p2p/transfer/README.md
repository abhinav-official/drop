# transfer

Chunked send and receive over the data channel. Board card S2, shipped.
Resume and streaming to disk stand in S5; the relay path stands in S4.

- `protocol.ts`: wire shapes. Manifest frame first (name, size, mime,
  chunk count per file), then binary chunks with an 8-byte header
  (file id, chunk index), then a done frame. Chunk payload 64 KiB,
  backpressure watermarks 4 MiB / 1 MiB, per the D-005 proposal in the
  S2 plan, flagged for lock.
- `sender.ts`: `sendFiles(channel, files, { onProgress })`. Pauses on
  `bufferedAmount` over the high-water mark; never queues a whole file
  into the channel buffer. `blobSource()` adapts a Blob or File.
- `receiver.ts`: `receiveFiles(channel, { onProgress, onFile })`.
  Assembles each file, verifies byte counts against the manifest at
  done, sends a complete frame the sender waits for, hands back
  Blobs. Unknown ids, out-of-order chunks, and bytes past the
  manifest size abort the session. Names pass `sanitizeName`.
- `stats.ts`: first-class transfer stats, both sides, about four
  events a second plus completion: bytes done, total, percent,
  current speed (smoothed), average speed, ETA, elapsed. Pass
  `onStats` to `sendFiles` or `receiveFiles`.

Limits, stated plainly:

- No app-layer crypto yet (S3). File names travel in clear inside the
  DTLS-encrypted channel; proof before names arrives with S3.
- No resume yet (S5). A dropped connection restarts the session.
- No disk streaming yet (S5). Received parts stand in memory until the
  file completes, so very large files cost receiver memory.
- One session moves its files one after another, in manifest order.
