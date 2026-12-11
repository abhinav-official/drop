# Flows

## Today: server holds the file

```mermaid
flowchart LR
    A[Sender browser] -->|upload, 100 MB cap| B[R2 and KV]
    B -->|24 h, then delete| C[Receiver browser]
    C -.->|6-letter code| B
```

## P2P mode: direct first

```mermaid
flowchart LR
    A[Sender browser<br/>secret stays here] <-->|WebRTC data channel<br/>chunked, checksummed| C[Receiver browser<br/>secret stays here]
    A -.->|room code| S[Signaling endpoint<br/>pairs, then steps out]
    C -.->|room code| S
```

The server sees a room number and ciphertext. No file bytes touch our storage.

## Direct fails: sealed relay

```mermaid
flowchart LR
    A[Sender browser] -->|ciphertext| R[Edge relay<br/>forwards sealed bytes]
    R -->|ciphertext| C[Receiver browser<br/>decrypts on device]
```

## Hybrid switch

```mermaid
flowchart TD
    F[File picked] --> Q{Large file and<br/>receiver online?}
    Q -->|yes| P[P2P mode<br/>direct, relay where direct fails]
    Q -->|no| R[R2 mode<br/>today's path, unchanged]
```

## Build steps

```mermaid
flowchart TD
    S0[S0 Setup: board and structure] --> S1[S1 Signaling]
    S1 --> S2[S2 Direct transfer]
    S2 --> S3[S3 Crypto]
    S3 --> S4[S4 Sealed relay]
    S4 --> S5[S5 Resume and streaming]
    S5 --> S6[S6 Hybrid switch]
    S6 --> S7[S7 Tests and cross-device check]
    S7 --> S8[S8 Ship and write-up]
    S8 --> S9[S9 FUTO ping with proof]
```
