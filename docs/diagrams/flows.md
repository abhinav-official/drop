# Flows

## Today: server holds the file

```mermaid
flowchart LR
    A[Sender browser] -->|upload, 100 MB cap| B[R2 and KV]
    B -->|24 h, then delete| C[Receiver browser]
    C -.->|6-letter code| B
```

## P2P mode: browser to browser only

```mermaid
flowchart LR
    A[Sender browser<br/>secret stays here] <-->|WebRTC data channel<br/>chunked, checksummed| C[Receiver browser<br/>secret stays here]
    A -.->|room code| S[Signaling endpoint<br/>pairs, then steps out]
    C -.->|room code| S
```

The server sees a room number and connection notes only. No file bytes touch our server or storage.

## Direct cannot connect: wait, then plain words

No relay stands behind the direct path (D-007). The interface waits
for the connection, then says so in plain words: check both sides
are online, the same network helps, or use Code mode up to 100 MB.

```mermaid
flowchart LR
    A[Sender browser] -.->|connection notes only| S[Signaling endpoint]
    C[Receiver browser] -.->|connection notes only| S
    A -->|waits, then plain words| U[User picks: keep waiting, same network, or Code mode]
```

## Hybrid switch

```mermaid
flowchart TD
    F[File picked] --> Q{Large file and<br/>receiver online?}
    Q -->|yes| P[P2P mode<br/>browser to browser only, waits for the connection]
    Q -->|no| R[R2 mode<br/>today's path, unchanged]
```

## Build steps

```mermaid
flowchart TD
    S0[S0 Setup: board and structure] --> S1[S1 Signaling]
    S1 --> S2[S2 Direct transfer]
    S2 --> S3[S3 Crypto]
    S3 --> S4[S4 Sealed relay<br/>superseded by D-007, removed]
    S4 --> S5[S5 Resume and streaming]
    S5 --> S6[S6 Hybrid switch]
    S6 --> S7[S7 Tests and cross-device check]
    S7 --> S8[S8 Ship and write-up]
    S8 --> S9[S9 FUTO ping with proof]
```
