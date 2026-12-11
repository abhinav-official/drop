# D-007: Direct only, no relay

Locked 11 Dec 2026, Abhinav's call. Supersedes D-003.

The sealed relay is removed. Direct mode is browser to browser only.
The transfer waits for the connection. No server carries file bytes.

Reasons, in plain words:

- Relay bandwidth lands on us. Ten people moving large files through
  our server is heavy, and the cost grows with every user.
- The serverless shape is the product. The pairing server swaps
  connection notes, then steps out. It never touches the file.
- The user asked for the transfer and waits for it. A clear waiting
  state serves that better than a silent road through our server.

The honest cost:

- Some pairs cannot connect directly. Strict NAT on one or both
  sides can block every direct path, and no relay stands behind it.
- The interface waits, then says so in plain words: check both
  sides are online, the same network helps, or use Code mode.
- Code mode stays the road for those cases, up to 100 MB, stored
  24 hours. Above 100 MB on a blocked pair, the transfer does not
  run. That limit stands stated, not hidden.

What leaves with the relay: the `src/p2p/relay/` section, the relay
note and credit frames, binary forwarding in the Room object, and
the path choice in the interface. The Worker is signaling only.
Encryption stays as D-004 locked it: the secret still gates the
file, and file names still move only after mutual proof.
