# Changelog

All notable changes to drop stand here.
Format follows Keep a Changelog.
Versions follow Semantic Versioning.

## v1.0.4 - 2026-12-28

### Highlights

- Changelog headings now match every repo: `## vX.Y.Z - date`.

### Documentation

- docs: unify changelog heading format

**Full Changelog**: https://github.com/abhinav-official/drop/compare/v1.0.3...v1.0.4

## v1.0.3 - 2026-12-28

README banner and icons now use the product orange.

### Highlights

- Banner `public/og.png` green to orange #E03E00, matching live product accent in src/theme.ts.
- PNG icons green to orange, matching favicon.svg.

### Fixed

- Stale green screenshot in README. No product behavior change.

## v1.0.2 - 2026-12-28

Badge colours now use the product accent.

### Highlights

- README badges in drop accent #E03E00, from src/theme.ts.
- No blue, green, pink, or black badge colours.

### Changed

- README badge colours only. No product behavior change.

## v1.0.1 - 2026-12-28

README refresh, Immich inspired.

### Highlights

- Logo, banner, release and license badges at the top.
- Highlights, privacy, self-host, and roadmap sections.
- Contributing rule: changelog update in the same pull request.

### Changed

- README structure and wording. No product behavior change.

## v1.0.0 - 2026-12-28

First stable release.
Live at [drop.zcurv.com](https://drop.zcurv.com).

### Highlights

- Code mode: send a file with a 6-letter code, up to 100 MB, auto-delete in 24 hours.
- Direct mode: browser to browser over WebRTC, no size cap from drop, nothing stored.
- Daily metrics: aggregate counts only, no names, codes, sizes, or user data.

### Added

- Code mode with 6-letter codes and 24 hour auto-delete.
- Direct mode with shareable links, sealed end to end.
- Resume after a dropped tab, only missing chunks move.
- Streaming save for large files where the browser allows it.
- Aggregate daily metrics for Code and Direct transfers.
- Decision records D-001 to D-007 in `docs/decisions/`.

### Security

- Direct secret rides in the link fragment and never reaches a server.
- Mutual proof runs before any file name moves.
- AES-GCM sealing with HKDF-SHA256 keys bound to the room code.
- No relay by design, no server carries Direct file bytes.

### Proof

- Cross-device Direct transfer with SHA-256 match on both sides.
- Production Code and Direct transfers with SHA-256 match.
- 156 unit tests passing.

[1.0.0]: https://github.com/abhinav-official/drop/releases/tag/v1.0.0

[1.0.1]: https://github.com/abhinav-official/drop/releases/tag/v1.0.1
