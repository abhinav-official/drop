# P2P mode

Large files go browser to browser. Nothing is stored anywhere.
Browser to browser only, no relay (D-007): the transfer waits for
the connection. R2 mode stands for small files and offline receivers.

| Section | Job |
|---|---|
| `signaling/` | Room code and secret words. Pairs the two browsers, then steps out |
| `peer/` | WebRTC peer connection and data channel |
| `crypto/` | Keys from the secret, proof before file names, checksums |
| `transfer/` | Chunked send and receive, resume, streaming to disk |
| `app-session.ts` | Interface session (S6): room, direct connection, secure transfer, stats, plain-word errors |

Rules: the secret never leaves the device. The server sees a room number and connection notes only.
