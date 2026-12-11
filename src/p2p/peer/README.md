# peer

The WebRTC peer connection and its data channel. Board card S2, shipped.

- `peer.ts`: `createPeer({ role, notes })`. Sender creates the channel
  and the offer; receiver answers. ICE notes flow through the S1
  signaling client; early candidates queue until the remote description
  stands. `signalingNotes()` adapts the S1 client to the peer.
- State events: `connecting`, `connected` (channel open), `failed`,
  `closed`. A connect timeout reports `failed` instead of hanging.
- STUN only: public Google STUN. No TURN, no relay (D-007). Where
  the direct path fails, state reports `failed` honestly and the
  interface says so in plain words; the transfer waits for the
  connection until the generous timeout or a cancel.
- The RTC factory is injectable, so tests drive the note flow with a
  fake. The default builds a real `RTCPeerConnection`.
