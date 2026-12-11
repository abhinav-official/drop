# S6 plan: hybrid switch and interface wiring

Board card S6. Stands on D-001 (code plus fragment secret), D-002
(drop-signal Worker), D-003 (sealed relay), D-004 (AES-GCM), D-005
(chunk rules). This card joins P2P mode to the live interface and
locks D-006, the size line.

Today the interface holds one road: pick a file up to 100 MB, upload
to R2, share a 6-letter code, receiver downloads within 24 hours.
P2P mode adds a second road in the same panels: the file moves
browser to browser, nothing is stored, both sides stand online at
once, and the full link carries the secret in its fragment. A typed
code alone holds no secret, so a typed code can only ever open the
R2 road (D-001). An offline receiver needs R2. The switch must say
both facts in plain words, at the moment of choice.

## D-006 scoring: the size line

Five criteria, ten points each. Clarity: can a first-time user
predict what happens. Speed: time from pick to receiver done.
Reliability: does it finish when people behave like people (tab
closed, receiver late, NAT strict). Server cost: R2 storage and
egress, KV writes, relay frames against free quotas. Proof value:
does the shipped shape show the P2P work.

| Rank | Option | Clarity | Speed | Reliability | Cost | Proof | Total /50 |
|---|---|---:|---:|---:|---:|---:|---:|
| 1 | (d) User picks, smart default | 8 | 9 | 9 | 8 | 10 | **44** |
| 2 | (b) P2P above 25 MB | 7 | 8 | 8 | 8 | 8 | 39 |
| 3 | (c) P2P whenever receiver is online | 4 | 9 | 5 | 10 | 9 | 37 |
| 4 | (a) P2P above 100 MB only | 8 | 6 | 9 | 6 | 7 | 36 |

Why (d) wins:

- (c) cannot stand as written. The sender shares before the receiver
  exists, so "whenever the receiver is online" is unknowable at pick
  time; in practice it means every send waits in a room, and a late
  receiver finds nothing. That kills the 24-hour code promise.
- (a) keeps P2P as an overflow road only. Most sends still pay the
  upload-then-download double trip and R2 cost, and the proof hides
  behind a size few users cross.
- (b) is a clean rule, and it becomes the smart default inside (d).
  Alone it still forces a small file with a waiting receiver onto R2,
  and forces a 30 MB file for an offline receiver into a room that
  may never fill.
- (d) puts the one fact only the user knows — "is the other person
  here now?" — in the user's hands, with a default that is right
  most of the time. Above 100 MB the choice collapses honestly:
  code mode cannot hold the file, so direct stands alone with the
  reason stated.

### The lock this plan proposes

- Two modes, named in user words: **Code** (upload, 6-letter code,
  24 hours, up to 100 MB) and **Direct** (browser to browser, no
  size cap from us, both online, full link with the secret).
- Smart default: file above 25 MiB defaults to Direct; at or below
  defaults to Code. The user can switch either way before sending,
  except Code above 100 MiB, which stands disabled with its reason.
- The choice UI states the trade in one line each: Code works when
  the receiver comes later; Direct needs both here now and stores
  nothing.
- Receiver side needs no choice: a typed code opens Code mode; a
  `/r/CODE#secret` link opens Direct mode. The link is the mode.

```mermaid
flowchart TD
    F[File picked] --> Q{Size}
    Q -->|over 100 MiB| D[Direct only<br/>Code cannot hold it]
    Q -->|over 25 MiB| DD[Default Direct<br/>user may switch to Code]
    Q -->|25 MiB or under| DC[Default Code<br/>user may switch to Direct]
    DD --> W[Room code plus full link<br/>wait for receiver]
    DC --> U[Upload to R2<br/>6-letter code, 24 hours]
    D --> W
    W --> T[Direct path, sealed relay<br/>where direct fails]
```

## Interface wiring

Same panels, same visual language (Astryx, current colors and
cards). No new screen.

### Send panel

- Dropzone accepts any size now; the size line under it names both
  roads instead of "up to 100 MB".
- After a file stands picked, a two-option mode switch shows Code
  and Direct with their one-line trades. The smart default stands
  selected; Code stands disabled above 100 MiB with its reason.
- Code mode: today's flow, byte for byte. Upload modal, code,
  share, copy link.
- Direct mode: button reads "Get my link". On send, a modal shows
  the room code large, the full link with copy and share, and the
  waiting state: "Waiting for the receiver. Keep this tab open.
  Anyone with the full link can receive the file."
- When the receiver joins: connecting state, then live transfer
  detail — path (Direct connection, or Relay after direct failed),
  progress bar, percent, bytes done of total, current speed,
  average speed, ETA, elapsed duration. Resume marker where the
  receiver already held bytes.
- Done state: file name, size, path, duration, average speed.
  Cancel closes the room. Errors in plain words (table below).

### Receive panel and link landing

- Typed code: today's flow, unchanged.
- Opening `/r/CODE#secret`: the receive panel shows a direct-receive
  state instead of the code boxes: "Someone is sending you a file
  directly. Nothing is stored on a server." A partial from an
  earlier session shows its resume state before connecting.
- "Receive file" button is the gesture. It connects, proves the
  secret, and the manifest names the file. Where the save picker
  stands (Chrome, Edge), it asks the save place with the real file
  name; where it does not, or the picker is refused, OPFS streams
  to disk and the done state offers the file as a download; memory
  stands last with its limit stated.
- Live download detail mirrors the sender: path, progress, percent,
  bytes, current and average speed, ETA, elapsed, resume marker.
- Done state: file name and size, path, duration. Where the sink
  was OPFS or memory, a Save button hands the file over.

### Plain-word errors

| Event | Words shown |
|---|---|
| Link secret wrong or proof fails | This link does not check out. Ask the sender for the full link again. |
| Peer leaves mid-transfer | The other side left. Reopen the same link to resume where it stopped. |
| Direct path failed, relay carried it | Direct connection failed, so the sealed relay carried the file. |
| Hash fail, clean restart (S5) | The partial file failed its check, so it restarted clean. |
| Room taken / signaling refused | This room is busy or closed. Ask for a fresh link. |
| Signaling unreachable | Cannot reach the pairing service. Check the connection and try again. |

## Code shape

| File | Job |
|---|---|
| `src/lib/mode.ts` | Mode decision, pure: size, user choice, smart default, what stands disabled and why |
| `src/lib/format.ts` | Add speed, ETA, duration, and GB-aware size formatting |
| `src/lib/config.ts` | Signaling endpoint from `VITE_SIGNAL_URL`, local-dev default |
| `src/p2p/app-session.ts` | One direct session each side: signaling, path selection, secure transfer, resume, stats and state callbacks, cancel |
| `src/hooks/useDirectSend.ts` | Sender state machine for the panel |
| `src/hooks/useDirectReceive.ts` | Receiver state machine, link parse, sink choice |
| `src/screens/Home/components/ModeSwitch.tsx` | Code / Direct choice with one-line trades |
| `src/screens/Home/components/TransferDetail.tsx` | Live detail block both sides share: path, bar, percent, bytes, speeds, ETA, elapsed |
| `src/screens/Home/components/DirectSendModal.tsx` | Room code, link, waiting, transfer, done, error |
| `src/screens/Home/components/DirectReceivePanel.tsx` | Link landing state in the receive panel |

`useSend`, `useReceive`, the R2 functions, and the code flow stand
untouched except where the panels branch on mode. One file per send
stands as today; the transfer layer already carries many, so
multi-file is a later interface step, stated plainly.

Receiver sink choice stands in the session layer: a custom sink
factory that, at manifest time, takes a persisted handle from the
resume record first, then the save picker inside the click's
activation window, then OPFS, then memory. A `?sink=opfs` or
`?sink=memory` query forces a route; the headless proof uses it
because the save picker cannot run headless, and it doubles as a
support lever.

## Config

- `VITE_SIGNAL_URL`: WebSocket base of drop-signal, for example
  `wss://signal.drop.zcurv.com`. Local-dev default
  `ws://127.0.0.1:8787`, matching `cd worker && npm run dev`.
- No secrets in code. The fragment secret is made per send, on the
  device.

Production values S8 must set:

1. Deploy the `drop-signal` Worker (`cd worker && npx wrangler
   deploy`), production `ROOM_PREFIX` empty, preview prefix set.
2. Route it: custom domain or route such as
   `signal.drop.zcurv.com/*` on the Worker, TLS on.
3. Set `VITE_SIGNAL_URL=wss://signal.drop.zcurv.com` in the Pages
   project environment (production and preview), then redeploy.
4. SPA fallback so `/r/CODE` serves the app: Pages `_redirects`
   with `/r/* /index.html 200`, or the Pages single-page-application
   setting. The fragment never reaches the server either way.
5. Confirm the R2 and KV bindings stand as today; P2P adds no
   binding to the Pages project. The Durable Object lives in the
   Worker (D-002), not in Pages.

## Tests and proof

- Unit: mode decision table (sizes at the lines, choice override,
  Code disabled over cap), stats formatting (speed, ETA, duration,
  size with GB).
- Existing 112 tests stay green; typecheck and lint green.
- E2E on this VM: build the app with `VITE_SIGNAL_URL` pointing at
  the local Worker, serve the build, drive two headless Chrome
  pages through the real interface. Sender picks a generated file
  above the 25 MiB line (default stands Direct), reads the link
  from the modal; receiver opens the link with `?sink=opfs`,
  clicks Receive; transfer runs on the sealed relay (direct UDP is
  blocked on this VM; the interface must say Relay). Assert both
  sides showed path, progress, speed, ETA, and duration mid-flight,
  done states stand, and the received file SHA-256 matches the
  source. Screenshots both sides mid-transfer and at done, under
  `e2e/shots/`.
- Direct-path interface proof stands for the Mac run, same script
  without the relay force. A `?path=relay` query forces the relay
  for the VM proof, same support-lever pattern as `?sink=`.

## Proof line for the board

S6: Hybrid switch. Mode choice with smart default (Direct above
25 MiB, Code at or below, Direct alone above 100 MiB), direct send
and receive wired into the panels with live path, progress, speed,
ETA, and duration. Proof: tests pass; built app driven end to end
in two headless Chrome pages, file above the line, relay path
named in the interface, hash match, screenshots taken.
