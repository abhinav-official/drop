# D-003: Relay form

Superseded by D-007 on 11 Dec 2026: the relay is removed, browser to browser only. This file stands as the record of the scored choice.

Locked 11 Dec 2026. Scored in `docs/plans/S4-sealed-relay-plan.md`, proven in the S4 end-to-end run.

| Rank | Option | Total /50 |
|---|---|---:|
| 1 | Edge relay in the Room Durable Object | **40** |
| 2 | Cloudflare Realtime TURN | 38 |
| 3 | Self-hosted coturn | 30 |

Lock rules:

- The room object forwards sealed frames unchanged, to the other peer only. It cannot read what it carries.
- Direct first with a 10 second deadline. Either side can propose the relay; the first proposal switches both. The path that carried the transfer stands in the result and the stats.
- Credit-window backpressure: 4 MiB window, enforced in the room. Frame cap 256 KiB, room cap 8 GiB.
- Free-tier shape: incoming WebSocket messages bill 20 to 1 against 100,000 requests a day, roughly 128 GiB of relay frames a day before quota. Over-limit operations fail; they do not bill.
- Cloudflare TURN stays the named upgrade if relay speed binds: first 1,000 GB of egress a month free, then $0.05 per GB. The peer already accepts injected ICE servers, so the upgrade needs no protocol change.
