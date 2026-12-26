# ChessLens Windows study-only packager: private candidate recipe

This is a proof of feasibility, not a released or signed Windows application.
It can build a local private test directory. Do not distribute that directory
until the source, license and clean-machine gates below are satisfied. Nothing
in this recipe changes the existing installer or local packaging command.

## Reproduce

On Windows x64, obtain a clean ChessLens Git checkout, Git, Node and the three
exact upstream archives. These are build prerequisites only, not prerequisites
of the generated app. Use a new destination directory, not an existing dist.

* Electron 45.2.3 Windows x64: https://github.com/electron/electron/releases/tag/v45.2.3
* Stockfish 19 Windows x86-64 universal: https://github.com/official-stockfish/Stockfish/releases/tag/sf_19
* chess.js 1.4.0: https://registry.npmjs.org/chess.js/-/chess.js-1.4.0.tgz

    node --test tests/private-packager.test.js
    node scripts/package-study-private.cjs <checkout> <new-output> <electron.zip> <stockfish.zip> <chess.js.tgz>

Run from the checkout and choose an output outside it with an existing parent directory. Use quotes around paths with spaces. Launch ChessLens.exe from the new folder.
If a build fails after it starts extracting files, regard the output as
incomplete; failed stages can remain in .chesslens-study-pending-* beside the output. Only a verified file set is renamed to your requested destination. Do not publish it.

The proposed recipe verifies archive hashes before extraction; app files are
read by exact name from Git HEAD, not copied from the worktree or dist. It
keeps official upstream license files, stockfish source/build scripts, and
the dependency notice, and excludes all downloaded Neo artwork. A final audit
requires exactly the expected file set. Study-only means screenshot capture
is unavailable; positions can still be studied by FEN and built-in sample.

## Verification to date

Real Windows sample launched out of a fresh local build with the child PATH
limited to Windows and System32. It returned six Stockfish candidates, drew
32 original SVG pieces and had capture disabled. The pinned-input build had
202 files totaling 478,989,615 bytes; this is expanded size, not download size.
Negative tests cover unintended artwork, missing files, bad archive hashes and
reuse of stale output. These results are not independent end-user adoption or
a clean-OS qualification. No runtime was uploaded.

## Gates before distribution

- Test on a clean Windows x64 machine without global Node/npm; test from a
  downloaded ZIP after extraction, standard user, offline sample analysis,
  expected publisher/SmartScreen behavior and an already-installed Full build.
  The private proof uses an isolated profile. Normal proof launch may share
  settings with the Full edition; decide whether that is intended.
- Generate and pin a complete component/source manifest; keep adequate access
  to matching ChessLens source and packaging scripts, Stockfish sources/build
  configuration and its NNUE network nn-1a298aa575a0.nnue, and any required
  source/redistribution terms of Electron 45.2.3/Chromium components (including
  FFmpeg). Reviewed official Stockfish sf_19 instructions require matching source
  and license. The code only inventories files, not copyright compliance.
- Build from tracked source and pinned archives on a clean runner, identify
  reproducibility limits, re-run the real study smoke on extracted bytes, sign
  if applicable, and verify artifact integrity before offering a binary.