# D-004: Crypto layer

Locked 11 Dec 2026. Scored in `docs/plans/S3-crypto-plan.md`, proven in the S3 end-to-end run.

| Rank | Option | Total /50 |
|---|---|---:|
| 1 | AES-GCM via WebCrypto, HKDF from the fragment secret | **44** |
| 2 | libsodium.js | 38 |
| 3 | DTLS only | 31 |

DTLS only stands disqualified by the relay rule: the S4 relay would see plaintext, and the secret would gate nothing.

Lock rules:

- Keys derive from the 16-byte fragment secret with HKDF-SHA256, salt bound to the room code, one label per purpose and direction.
- Both sides prove knowledge of the secret with fresh nonces before a file name moves. A wrong secret fails closed.
- Every frame seals with AES-GCM and a counter nonce. Kind, counter, and chunk header ride as authenticated data. Replay and tamper abort the transfer.
- The file SHA-256 rides the sealed done frame and checks end to end.
- Stated limit: the link secret is the whole trust root. No forward secrecy beyond per-session keys and fresh proof nonces.
