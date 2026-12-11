# P2P mode

Large files go browser to browser. Nothing is stored anywhere.
Direct first, sealed relay where direct fails, R2 mode for small files and offline receivers.

| Section | Job |
|---|---|
| `signaling/` | Room code and secret words. Pairs the two browsers, then steps out |
| `peer/` | WebRTC peer connection and data channel |
| `crypto/` | Keys from the secret, proof before file names, checksums |
| `relay/` | Sealed relay client. Forwards ciphertext it cannot read |
| `transfer/` | Chunked send and receive, resume, streaming to disk |

Rules: the secret never leaves the device. The server sees a room number and ciphertext.
