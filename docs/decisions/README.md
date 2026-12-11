# Decisions

One file per locked decision. A decision locks before its build step starts.
An open decision holds no code.

| ID | Decision | State |
|---|---|---|
| D-001 | Code shape: 6-letter code, secret in link fragment | Locked 11 Dec 2026 |
| D-002 | Signaling host: Worker plus Durable Object per room | Locked 11 Dec 2026 |
| D-003 | Relay form: edge relay in the Room object | Superseded by D-007, 11 Dec 2026 |
| D-004 | Crypto layer: AES-GCM via WebCrypto, HKDF from secret | Locked 11 Dec 2026 |
| D-005 | Chunk and resume rules: 64 KiB chunks, 4/1 MiB marks | Locked 11 Dec 2026 |
| D-006 | Size line: user picks, Direct default above 25 MiB | Locked 11 Dec 2026 |
| D-007 | Direct only, no relay; transfer waits for the connection | Locked 11 Dec 2026 |
