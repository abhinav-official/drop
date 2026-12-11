# relay

The fallback where the direct path fails: strict NAT, corporate firewall.
The relay forwards sealed bytes only. It cannot read what it carries.
Board card S4, decision D-003 (scored in `docs/plans/S4-sealed-relay-plan.md`).

Shipped in S4:

| File | Job |
|---|---|
| `protocol.ts` | Shared constants, frame tag wrap/unwrap, credit check, relay accountant (window, counters, cap) |
| `transport.ts` | `RelayTransport`: the `TransferChannel` surface over the signaling socket, credit-window backpressure |
| `path.ts` | Direct-first selection: peer, deadline, `relay` note, fallback, path in state |

Rules:

- One socket per peer, shared with signaling. Text frames carry notes
  and `relay-credit` control; binary frames carry sealed relay data,
  forwarded unchanged to the other peer only.
- Frame cap 256 KiB: a sealed 64 KiB chunk and a sealed manifest both
  fit, nothing larger relays.
- Credit window 4 MiB in flight per direction. The consuming side
  grants by cumulative consumed count; unacked bytes report as
  `bufferedAmount`, so the D-005 watermarks work unchanged. The room
  enforces window plus 1 MiB slack and closes a flooding sender.
- Room cap 8 GiB relayed, both directions together. Counters are the
  only relay state; they ride the socket attachment across
  hibernation. No content, no history, room dies with its sockets.
- Either side may propose relay with a `relay` note; the first
  proposal switches both. `connectTransport` reports the path that
  carried the transfer: `direct` or `relay`.

Proof: `tests/p2p-relay.test.ts` and `cd e2e && npm run e2e:relay`
(forced relay, crypto on, 128 MiB, hash match, frame log checked
ciphertext-only).
