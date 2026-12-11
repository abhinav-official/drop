# D-005: Chunk and resume rules

Locked 11 Dec 2026, from the S2 plan proposal, proven in the S2 end-to-end run.

- Chunk size: 64 KiB flat, with an 8-byte header (file id plus chunk index).
- Backpressure: pause at 4 MiB in the channel buffer, resume at 1 MiB.
- No ack frames in S2. The sender resolves on the receiver `complete` frame.
- Resume and the ack window stand in S5, with streaming to disk.

WarpDrop comparison stands in `docs/plans/S2-direct-transfer-plan.md`: their marks run 16/4 MiB with a 32 MiB unacked window. Our smaller marks fit browser memory. (Written when a relay path stood; D-007 removed it, the marks stand.) The ack window returns in S5 where disk streaming needs it.
