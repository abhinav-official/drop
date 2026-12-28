<div align="center">

<img src="public/icon-512.png" alt="drop logo" width="96" height="96" />

# drop

**Send any file. Code for small, Direct for large. No accounts. No waiting.**

[![Release](https://img.shields.io/github/v/release/abhinav-official/drop?style=flat-square&color=E03E00)](https://github.com/abhinav-official/drop/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-E03E00?style=flat-square)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-156%20passing-E03E00?style=flat-square)](#proof)
[![Live site](https://img.shields.io/badge/live-drop.zcurv.com-E03E00?style=flat-square)](https://drop.zcurv.com)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-E03E00?style=flat-square)](#contributing)

[Live demo](https://drop.zcurv.com) · [How it works](https://drop.zcurv.com/how-it-works) · [Changelog](CHANGELOG.md) · [Releases](https://github.com/abhinav-official/drop/releases) · [Decisions](docs/decisions/README.md)

<img src="public/og.png" alt="drop. Browser to browser. Nothing stored." width="840" />

</div>

---

## Highlights

- **Code mode.** Pick a file, get a 6-letter code, share it any way. Up to 100 MB. Auto-deletes in 24 hours. Receiver can be offline.
- **Direct mode.** Browser to browser over WebRTC. No size cap from drop. Nothing stored, ever. Both sides online.
- **No accounts.** No sign up, no login, no waiting. That line stands frozen in [`heart.lock`](heart.lock).
- **Sealed end to end.** Direct secret rides in the link fragment and never reaches a server. AES-GCM sealing, mutual proof before file names move.
- **Resume.** Kill the tab at 40%, reconnect with the same link, only missing chunks move.
- **Self-hostable.** Runs on Cloudflare free tier at personal scale. Fork it, host your own.

## How it works

drop picks the right mode for the size. One file at or under 25 MiB defaults to Code. Above that, Direct. You can switch either way up to 100 MiB. Above 100 MiB, or with many files, Direct carries it.

| Mode | Best for | How it moves | Limit |
|---|---|---|---|
| **Code** | Small files, receiver offline | Stored, auto-deletes in 24 hours | 100 MB |
| **Direct** | Large files, many files, both online | Browser to browser over WebRTC. Nothing stored | No cap from drop |

### Direct mode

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
- **No relay, on purpose.** If a network pair cannot connect directly, drop waits and says so plainly. Code mode stands the road up to 100 MB. No server ever carries your file bytes. See [D-007](docs/decisions/D-007-direct-only.md).
- **Resume and streaming.** Large files stream to disk where the browser allows it, so a 700 MB file does not need 700 MB of RAM.
- **Live detail.** Speed now, average speed, time left, elapsed, per-file progress, and a block-grid transfer visual.

The Signal Worker holds rooms in memory while both sides connect, passes connection notes, and stores nothing. It sees a room code and connection metadata. It never sees the secret, file names, or file bytes.

### Code mode

Pick a file, get a 6-letter code, share it any way you like: read it on a call, type it in a chat. The receiver enters the code and downloads. Files auto-delete in 24 hours. No account on either side.

## Why

Sharing a file should need no account and no waiting.

The Direct mode exists for the photographer problem: a wedding shoot split across a dozen expiring Drive links, upload then download, two people 200 km apart. With drop, the photographer picks the whole set once, sends one link, and the files move straight from their machine to yours. The only cost is the internet both sides already pay for.

## Privacy

- Direct file bytes never touch a server. No relay, by design.
- Direct secret stays in the link fragment. Servers never see it.
- Code files auto-delete in 24 hours.
- Metrics store aggregate daily counts only. No names, codes, sizes, user, device, referrer, or country. See [`docs/metrics.md`](docs/metrics.md).
- Privacy page: [drop.zcurv.com/privacy](https://drop.zcurv.com/privacy)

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

## Stack

| Layer | Stands on |
|---|---|
| Interface | React 19, Vite, TypeScript |
| Hosting | Cloudflare Pages, push to `main` deploys |
| Code storage | Cloudflare R2 (1-day lifecycle) + KV for codes |
| Signaling | Cloudflare Worker + one Durable Object per room, hibernation WebSockets |
| Direct transport | WebRTC data channel, 64 KiB chunks, backpressure, ack-window resume |
| Crypto | WebCrypto AES-GCM + HKDF-SHA256, incremental SHA-256 |
| Tests | Vitest unit suite + headless-Chrome end-to-end proofs in `e2e/` |

Every load-bearing choice stands written as a scored decision in [`docs/decisions/`](docs/decisions/README.md). The build board stands in [`docs/BOARD.md`](docs/BOARD.md).

## Self-host

### Run locally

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

The site reads `VITE_SIGNAL_URL` at build time. See [`.env.example`](.env.example).

### Deploy on Cloudflare

1. Fork this repo.
2. Create an R2 bucket and a KV namespace. Put your KV namespace ID in `wrangler.toml`.
3. Create a Pages project from your fork. Push to `main` deploys the site.
4. Deploy the Signal Worker from `worker/` (`npx wrangler deploy`). Set your own route in `worker/wrangler.toml`.
5. Set `VITE_SIGNAL_URL=wss://your-signal-host` in `wrangler.toml` vars, production and preview.
6. Replace the ads IDs (`index.html`, `public/ads.txt`, `src/lib/ads.ts`) with your own, or remove them.

The whole thing runs on Cloudflare free tier at personal scale.

## Roadmap

- [ ] Metrics lock and private dashboard
- [ ] Product Hunt story refresh
- [ ] SEO pages: photographer, large file, peer to peer
- [ ] Demo media in this README

Roadmap items stand open until shipped. No dates promised.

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
- Update [`CHANGELOG.md`](CHANGELOG.md) under Unreleased in the same pull request.

## License

[MIT](LICENSE). Use it, fork it, host your own.

---

<div align="center">

Built by [Abhinav Jha](https://zcurv.com) · Live at [drop.zcurv.com](https://drop.zcurv.com)

</div>
