# drop board

One file holds the state. Any agent reads this file first.
One card stands in Doing at a time. A card moves to Done with its proof line.

Product: drop, file sharing with a code, no accounts. Live at drop.zcurv.com.
Build in progress: P2P mode for large files. Direct first, server only where direct fails.
Reason: shipped proof of peer-to-peer work. Evidence, not entries.

## Doing

- S0: Setup. Board, folders, and diagrams in the repo. Current code read.

## Next

- S1: Signaling. Room code plus secret words. Edge endpoint pairs the two browsers, then steps out.

## Backlog

- S2: Direct transfer. WebRTC data channel, chunked send and receive.
- S3: Crypto. Keys from the secret, proof before file names, checksums end to end.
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

## Decisions

- D-001: Code shape. Open.
- D-002: Signaling host on Cloudflare. Open.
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
