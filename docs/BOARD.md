# drop board

One file holds the state. Any agent reads this file first.
One card stands in Doing at a time. A card moves to Done with its proof line.

Product: drop, file sharing with a code, no accounts. Live at drop.zcurv.com.
Build in progress: P2P mode for large files. Direct first, server only where direct fails.
Reason: shipped proof of peer-to-peer work. Evidence, not entries.

## Doing

- S2: Direct transfer. WebRTC data channel, chunked send and receive.

## Next

- S3: Crypto. Keys from the secret, proof before file names, checksums end to end.

## Backlog

- S4: Sealed relay. Edge relay forwards ciphertext where the direct path fails.
- S5: Resume and streaming to disk where the browser allows it.
- S6: Hybrid switch. Large files go P2P, small and offline stay on R2, one interface.
- S7: Tests and the cross-device check.
- S8: Ship. Live on drop.zcurv.com, open source, plain build write-up.
- S9: FUTO ping with the proof link. The application sends from the Job Hunt chat.

## Review

- None.

## Done

- P1: Design picked. Hybrid, not a full switch. WarpDrop read as reference, code written by us. Proof: Tech chat, 11 Dec 2026.
- S1: Signaling. `drop-signal` Worker with one Durable Object per room, hibernation WebSockets, role refusal, note allowlist and 64 KB cap, presence frames. Client and secret-in-fragment link code in `src/p2p/signaling/`. Proof: 38 tests pass, app and worker typecheck pass, end-to-end pairing proof green on Muse's server, 11 Dec 2026. Mac test stands after pull.
- S0: Setup. Board, folders, and diagrams in the repo on branch `p2p-mode`. Current code read: React 19, Vite, Astryx, Pages Functions, R2 binding FILES, KV binding CODES, no Durable Object binding yet. Proof: commits `3c13ca4` and `99a495e`, read back from GitHub, 11 Dec 2026.

## Decisions

- D-001: Code shape. Locked: 6-letter code, secret in the link fragment.
- D-002: Signaling host. Locked: separate Worker, one Durable Object per room.
- D-003: Relay form. Open.
- D-004: Crypto layer. Open.
- D-005: Chunk and resume rules. Open.
- D-006: Size line between P2P and R2. Open.

## Rules

- Work stands on branch `p2p-mode` until S8. Main deploys the live site.
- Docs and code stand in sections. Each section holds its own README.
- Diagrams stand as Mermaid in Markdown. GitHub renders the preview.
- The secret never leaves the device. The server sees a room number and ciphertext.
- No file bytes touch our storage in P2P mode.
- Build and end-to-end test on Muse's server first. Then pull to the Mac and test there. Cross-device testing stands after the build finishes.
