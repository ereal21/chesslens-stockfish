# Contributing to ChessLens

A good issue contains one position, one action, and a visible result. For example: “Load this FEN, select candidate 2, press Next twice, then return to Original board; the side-to-move indicator changed.” Include the ChessLens version, Windows version, display scale and whether the board was captured or entered as FEN. Do not post private games, usernames or whole desktops without permission.

## Local development

1. Follow [Installation](README.md#installation). Use the full setup for recognition tests.
2. Start a focused branch. Add a regression test with a synthetic board or position; explain what failed before your change.
3. Run `npm.cmd test`. For study UI and capture-recovery changes, run `npm.cmd run test:study`. For recognition changes, also run `npm.cmd run test:vision`.
4. The Windows desktop smoke tests (`npm.cmd run test:ui`, `npm.cmd run test:live`) require an unlocked desktop. They may take screenshots saved locally under ignored `test-output/`. Close sensitive windows first, or use the synthetic `test:study` fixtures instead. Do not upload screenshots from unrelated apps.
5. Explain what you exercised and what you could not verify. Keep changes to one behavior per pull request.

See [ROADMAP.md](ROADMAP.md) for suggested problems. Report reproducible upstream issues to the relevant dependency only after isolating them. Do not add a commercial piece set, engine binary, capture, or build output to Git. Contributions are licensed under the project’s [GPL-3.0-only license](LICENSE); third-party contributions must retain appropriate notices and explicit redistribution rights.
