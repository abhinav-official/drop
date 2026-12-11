# D-006: Size line between P2P and R2

Locked 11 Dec 2026. Scored in `docs/plans/S6-hybrid-switch-plan.md`, proven in the interface end-to-end run.

| Rank | Option | Total /50 |
|---|---|---:|
| 1 | User picks, smart default | **44** |
| 2 | P2P above 25 MB | 39 |
| 3 | P2P whenever the receiver is online | 37 |
| 4 | P2P above 100 MB only | 36 |

Lock rules:

- Two modes stand named **Code** and **Direct**. Code is today's road: 6-letter code, stored 24 hours, up to 100 MB. Direct is browser to browser, nothing stored, any size, both sides online.
- Smart default: above 25 MiB Direct stands suggested; at or below, Code. The user may switch either way.
- Above 100 MiB, Code stands disabled with its reason stated in plain words.
- The link is the mode on the receive side: a typed code opens Code; a `/r/CODE#secret` link opens Direct.
