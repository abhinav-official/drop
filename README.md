<div align="center">

# drop

**Send any file. Code for small, Direct for large. No accounts. No waiting.**

[![Live site](https://img.shields.io/badge/live-drop.zcurv.com-111111?style=flat-square)](https://drop.zcurv.com)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-156%20passing-brightgreen?style=flat-square)](#proof)
[![Cloudflare Pages](https://img.shields.io/badge/hosting-Cloudflare%20Pages-orange?style=flat-square)](https://pages.cloudflare.com)
[![WebRTC](https://img.shields.io/badge/direct%20mode-WebRTC-purple?style=flat-square)](#direct-mode)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-ff69b4?style=flat-square)](#contributing)

[**Open drop.zcurv.com**](https://drop.zcurv.com) · [How it works](https://drop.zcurv.com/how-it-works) · [Decisions](docs/decisions/README.md) · [Board](docs/BOARD.md) · [Changelog](CHANGELOG.md) · [Releases](https://github.com/abhinav-official/drop/releases)

</div>

---

drop sends files two ways, and picks the right one for the size:

| Mode | Best for | How it moves | Limit |
|---|---|---|---|
| **Code** | Small files, receiver offline | Stored encrypted in transit, auto-deletes in 24 hours | 100 MB |
| **Direct** | Large files, many files, both online | Browser to browser over WebRTC. Nothing stored, ever | No cap from us |

One file at or under 25 MiB defaults to Code. Above that, Direct. You can switch either way up to 100 MiB. Above 100 MiB, or with many files, Direct carries it.

## Why

Sharing a file should need no account and no waiting. That line stands frozen in [`heart.lock`](heart.lock), and every build decision answers to it.

The Direct mode exists for the photographer problem: a wedding shoot split across a dozen expiring Drive links, upload then download, two people 200 km apart. With drop, the photographer picks the whole set once, sends one link, and the files move straight from their machine to yours. The only cost is the internet both sides already pay for.

## Direct mode

```mermaid
flowchart LR
    A[Sender browser] -->|1. creates room<br/>6-letter code| S[Signal Worker<br/>pairing only]
    B[Receiver browser] -->|2. joins room<br/>with link| S
    S -.->|3. swaps connection notes<br/>then steps out| A
    S -.->|3. swaps connection notes<br/>then steps out| B
    A ==>|4. sealed chunks, WebRTC<br/>browser to browser| B
```

- **The secret never leaves the device.** Sixteen random bytes ride in the link fragment after `#`. Fragments never reach a server. The typed 6-letter code alone opens Code mode only; Direct needs the full link.
- **Proof before names.** Both sides prove they hold the secret with a mutual HMAC handshake before any file name moves. A wrong secret fails closed.
- **Sealed end to end.** AES-GCM via WebCrypto, HKDF-SHA256 keys bound to the room code, per-frame counter nonces, replay and tamper abort. File SHA-256 rides in the sealed done frame.
- **No relay, on purpose.** If a network pair cannot connect directly, drop waits and says so plainly. Code mode stands the road up to 100 MB. No server ever carries your file bytes, so nobody pays for your bandwidth. See [D-007](docs/decisions/D-007-direct-only.md).
- **Resume and streaming.** Kill the tab at 40%, reconnect with the same link, only the missing chunks move. Large files stream to disk where the browser allows it, so a 700 MB file does not need 700 MB of RAM.
- **Live detail.** Speed now, average speed, time left, elapsed, per-file progress, and a block-grid transfer visual that moves at the speed of the transfer. Numbers animate and round for readability.

The Signal Worker holds rooms in memory while both sides connect, passes connection notes, and stores nothing. It sees a room code and connection metadata. It never sees the secret, file names, or file bytes.

## Code mode

Pick a file, get a 6-letter code, share it any way you like: read it on a call, type it in a chat. The receiver enters the code and downloads. Files auto-delete in 24 hours. No account on either side.

## Proof

Numbers from real runs, not estimates:

| Check | Result |
|---|---|
| Cross-device Direct, Mac to phone | 717,986,609 bytes, SHA-256 match both sides, about 3.3 MB/s average on LAN |
| Production Direct | 31,457,280 bytes, SHA-256 match |
| Production Code | Upload, code typed, bytes back, SHA-256 match |
| Resume | Killed at 40% of 128 MiB, resent only the missing 76.8 MiB, hash match |
| Wrong secret | Refused before file names move, both directions |
| Unit tests | 156 passing |
| Signal cost | About 3 requests per transfer against a 100,000/day free ceiling, roughly 30,000 Direct transfers a day at zero cost |

## Stack

| Layer | Stands on |
|---|---|
| Interface | React 19, Vite, TypeScript |
| Hosting | Cloudflare Pages, push to `main` deploys |
| Code storage | Cloudflare R2 (1-day lifecycle) + KV for codes |
| Signaling | Cloudflare Worker + one Durable Object per room, hibernation WebSockets, git-connected |
| Direct transport | WebRTC data channel, 64 KiB chunks, backpressure, ack-window resume |
| Crypto | WebCrypto AES-GCM + HKDF-SHA256, fresh-written incremental SHA-256 |
| Tests | Vitest unit suite + headless-Chrome end-to-end proofs in `e2e/` |

Every load-bearing choice stands written as a scored decision in [`docs/decisions/`](docs/decisions/README.md): code shape, signaling host, crypto layer, chunk rules, size line, and why there is no relay. The build board with proof lines stands in [`docs/BOARD.md`](docs/BOARD.md).

## Run it yourself

```bash
npm install
npm run dev          # site on localhost
npm test             # 156 unit tests
npm run typecheck
```

Direct mode needs the Signal Worker beside it:

```bash
cd worker
npm install
npm run dev          # ws://127.0.0.1:8787, the local default
```

The site reads `VITE_SIGNAL_URL` at build time. Local development defaults to the worker above; see [`.env.example`](.env.example).

### Self-host on Cloudflare

1. Fork this repo.
2. Create an R2 bucket and a KV namespace. Put your KV namespace ID in `wrangler.toml` (the one in the repo points at the live site).
3. Create a Pages project from your fork. Push to `main` deploys the site.
4. Deploy the Signal Worker from `worker/` (`npx wrangler deploy`), or git-connect it in the dashboard with root directory `worker/`. Set your own route in `worker/wrangler.toml`.
5. Set `VITE_SIGNAL_URL=wss://your-signal-host` in `wrangler.toml` vars, production and preview.
6. Replace the ads IDs (`index.html`, `public/ads.txt`, `src/lib/ads.ts`) with your own, or remove them.

The whole thing runs on Cloudflare's free tier at personal scale. First wall at growth stands KV writes in Code mode, about 500 uploads a day; Workers Paid removes it.

## Project layout

```text
src/p2p/signaling/   room client, secret, share links
src/p2p/peer/        WebRTC peer setup, ICE through signaling
src/p2p/crypto/      HKDF keys, mutual proof, sealed frames
src/p2p/transfer/    chunking, manifest, resume, sinks, live stats
worker/              drop-signal: one Durable Object per room
functions/           Pages Functions for Code mode
docs/decisions/      scored, locked decisions D-001 to D-007
docs/plans/          one plan per build card, written before code
e2e/                 headless-Chrome end-to-end proofs
tests/               Vitest unit suite
```

## Contributing

Issues and pull requests stand welcome. Two house rules:

- Read [`heart.lock`](heart.lock) first. If the change does not serve "no account and no waiting", say so before building it.
- Load-bearing choices get a decision file in `docs/decisions/` with scored options, the way D-001 to D-007 stand.

## License

[MIT](LICENSE). Use it, fork it, host your own.

---

<div align="center">

Built by [Abhinav Jha](https://zcurv.com) · Live at [drop.zcurv.com](https://drop.zcurv.com)

</div>
