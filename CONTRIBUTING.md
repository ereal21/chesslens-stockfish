# Contributing to ChessLens

For a bug report, include the Windows version, app version, steps to reproduce, and what you expected. For board recognition, a FEN and a crop of the board are especially useful. Remove usernames and other private details before sharing an image.

## Local checks

1. Follow the [installation instructions](README.md#installation).
2. Make changes on a branch and keep each pull request focused on one issue.
3. Run `npm.cmd test`. For visual changes, run `npm.cmd run test:vision`. For live tracking changes, also run `npm.cmd run test:live` in an unlocked desktop session.
4. Describe the behavior before and after the change and include the checks you ran.

Use synthetic board fixtures for regression tests. Keep downloads, local profiles, screen captures and compiled packages out of commits. The setup script obtains runtime assets separately.
