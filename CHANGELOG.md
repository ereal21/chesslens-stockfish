# Changelog

## v1.0.1 | 2026-12-26

- Fix a false-success installation state after interrupted downloads: empty or truncated executables and unreadable recognition images are no longer treated as installed just because their filenames exist.
- Add an offline `npm run doctor` check with separate FEN-study and capture results, component-specific repair commands, and optional strict capture checking.
- Rerunning setup restores broken Stockfish or capture references, preserves healthy files, and reports the usable mode. An incomplete Electron runtime now prompts a locked dependency reinstall.
- A UTF-8 BOM in a manually created engine manifest is accepted by diagnosis and runtime alike.

## v1.0.0 | 2026-12-26

First tagged public source release, following the initial untagged project commits. The earlier untagged package used the internal number 1.2.0; this release aligns the package and Git tag at 1.0.0.

- Up to 12 legal candidate moves, five numbered rank colors, selectable score rows, and interactive follow-up lines that do not alter the original position.
- Reconcile castling and bounded skipped moves; clearer behavior on uncertain or blank recognition frames.
- Preserve usable Stockfish principal variations during cancellation and compare scores at matching depths.
- Original, redistributable piece diagrams and a FEN-study installation mode independent of external recognition artwork.
- Source-only Windows distribution with one-click setup, locked npm dependencies, local processing, a GPL license, contribution notes, and test commands.

Read the [release notes](https://github.com/ereal21/chesslens-stockfish/releases/tag/v1.0.0) and [six-month roadmap](ROADMAP.md).
