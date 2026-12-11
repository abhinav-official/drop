# drop board

One file holds the state. Any agent reads this file first.
One card stands in Doing at a time. A card moves to Done with its proof line.

Product: drop, file sharing with a code, no accounts. Live at drop.zcurv.com.
Build in progress: P2P mode for large files. Browser to browser only, no relay (D-007); the transfer waits for the connection.
Reason: shipped proof of peer-to-peer work. Evidence, not entries.

## Doing

- S9: FUTO ping with the proof link. The application sends from the Job Hunt chat.

## Next

- None.

## Backlog

- Open-source the repo and write the plain build write-up (what broke: NAT paths, chunking, resume, relay removal, insecure-address silent wait).

## Review

- None.

## Done

- S8: Ship. Direct mode live on drop.zcurv.com. Proof: signal Workers deployed and git-connected (drop-signal on main, drop-signal-preview on p2p-mode, root worker/), signal hosts answer with valid TLS; Pages signal values in wrangler.toml vars; preview Direct proof 31,457,280 bytes hash match; merge 3eb3a34 to main; production Direct proof 31,457,280 bytes, SHA-256 match, wall 3,171 ms; production Code smoke 123,457 bytes up and back, SHA-256 match; /r/ path serves the app; 11 Dec 2026.
- S7: Tests and the cross-device check. Proof: Mac tests 119 pass, interface and resume end-to-end direct pass on the Mac; cross-device Mac to phone, 717,986,609-byte file, live speed, ETA, duration and progress watched on the phone, SHA-256 match on both sides (`0d1e6b33…`), 11 Dec 2026. Faults found and fixed on the way: modal outside-tap close, insecure-address silent wait (now fails fast in plain words), modal scroll and mobile layout, animated rounded numbers.
- P1: Design picked. Hybrid, not a full switch. WarpDrop read as reference, code written by us. Proof: Tech chat, 11 Dec 2026.
- S6: Hybrid switch. Code and Direct modes in one interface, smart default above 25 MiB, live transfer detail both sides. Proof: 126 tests pass; interface end-to-end 32 MiB through the real screens, hash match, screenshots checked, 11 Dec 2026.
- S5: Resume and streaming. Disk sinks (File System Access, OPFS, memory last resort), have-ranges resume, ack window, hash-fail restart. Proof: 112 tests pass; kill-at-40% end-to-end, 128 MiB, only missing chunks resent, hash match after resume, 11 Dec 2026.
- S4: Sealed relay. Room object forwards sealed frames only, credit-window backpressure, direct-first path selection with relay fallback. Proof: 100 tests pass; forced-relay end-to-end 128 MiB, crypto on, hash match, 2,055 frames logged at the Worker with no plaintext marker or file name in any frame, 11 Dec 2026. Superseded by D-007 the same day: relay removed, browser to browser only.
- S3: Crypto. AES-GCM via WebCrypto, HKDF keys from the fragment secret, mutual proof before file names, sealed manifest and chunks, SHA-256 end to end. Proof: 84 tests pass; end-to-end 256 MiB hash match with crypto on, wrong-secret receiver refused before names move, 11 Dec 2026.
- S2: Direct transfer. WebRTC peer and data channel, 64 KiB chunks, backpressure, live stats both sides (speed, ETA, duration, progress). Proof: 69 tests pass; end-to-end 384 MiB plus a second file, SHA-256 match, on Muse's server through a local relay stand-in because direct UDP is blocked there. Direct-path proof stands for the Mac run. 11 Dec 2026.
- S1: Signaling. `drop-signal` Worker with one Durable Object per room, hibernation WebSockets, role refusal, note allowlist and 64 KB cap, presence frames. Client and secret-in-fragment link code in `src/p2p/signaling/`. Proof: 38 tests pass, app and worker typecheck pass, end-to-end pairing proof green on Muse's server, 11 Dec 2026. Mac test stands after pull.
- S0: Setup. Board, folders, and diagrams in the repo on branch `p2p-mode`. Current code read: React 19, Vite, Astryx, Pages Functions, R2 binding FILES, KV binding CODES, no Durable Object binding yet. Proof: commits `3c13ca4` and `99a495e`, read back from GitHub, 11 Dec 2026.

## Decisions

- D-001: Code shape. Locked: 6-letter code, secret in the link fragment.
- D-002: Signaling host. Locked: separate Worker, one Durable Object per room.
- D-003: Relay form. Superseded by D-007.
- D-004: Crypto layer. Locked: AES-GCM via WebCrypto, HKDF from the fragment secret.
- D-005: Chunk and resume rules. Locked: 64 KiB chunks, 4/1 MiB backpressure marks, ack window in S5.
- D-006: Size line. Locked: user picks, smart default Direct above 25 MiB, Code disabled above 100 MiB.
- D-007: Direct only. Locked: no relay, browser to browser only, transfer waits for the connection. Supersedes D-003.

## Rules

- Work stands on branch `p2p-mode` until S8. Main deploys the live site.
- Docs and code stand in sections. Each section holds its own README.
- Diagrams stand as Mermaid in Markdown. GitHub renders the preview.
- The secret never leaves the device. The server sees a room number and connection notes only.
- No file bytes touch our storage in P2P mode.
- Build and end-to-end test on Muse's server first. Then pull to the Mac and test there. Cross-device testing stands after the build finishes.
