# crypto

App-layer crypto for P2P mode. Board card S3, decision D-004 option
(b) in the S3 plan: AES-GCM via WebCrypto, keys from the fragment
secret. The same sealed frames ride the direct channel now and the
S4 sealed relay later; a relay forwards bytes it cannot read.

- `keys.ts`: HKDF-SHA256 over the 16-byte secret, salt bound to the
  room code, one info label per purpose and direction. Proof keys
  (HMAC) and encryption keys (AES-GCM 256) never share a job, and
  directions never share an encryption key.
- `session.ts`: mutual proof before file names move. Both sides
  send a fresh nonce, then an HMAC proof over role, code, and both
  nonces. Wrong secret fails closed; no manifest is sent and none
  is accepted. After proof, every frame seals: kind byte, u64
  counter, chunk header in clear for chunks, AES-GCM ciphertext.
  Nonce is the counter; AAD binds kind, counter, and header. The
  receiver demands the exact next counter, so replay, reorder, or
  tamper aborts the session.
- `sha256.ts`: incremental SHA-256, written fresh. Sender hashes
  while slicing, receiver hashes while chunks land, the sealed done
  frame carries per-file hashes, and `complete` sends only on a
  full match.

Wire overhead: 25 bytes per 64 KiB chunk, about 0.04%.

Limits, stated plainly:

- The secret is the whole trust root. Anyone with the full link
  holds it (D-001). There is no forward secrecy beyond per-session
  keys and fresh proof nonces; a leaked link compromises that
  share, not past or future shares with different secrets.
- WebCrypto needs a secure context: HTTPS or localhost.
