# Third-party notices and distribution boundaries

The ChessLens source package contains this project’s code, original vector pieces, documentation, and captures of its own UI, licensed under [GPL-3.0-only](LICENSE). It does not contain downloaded engine binaries, Electron, npm dependency directories, or Chess.com piece PNGs.

| Component | Role and terms |
| --- | --- |
| [Node.js 24.24.0](https://nodejs.org/dist/v24.24.0/) | The Windows launcher downloads the official x64 archive for project-local use and checks its SHA-256. It is not included in the release ZIP. The distribution includes upstream notices for Node, npm and their dependencies. |
| [Stockfish 19](https://github.com/official-stockfish/Stockfish/releases/tag/sf_19) | Separate UCI engine, GPL version 3. Setup downloads the official Windows universal archive and checks its SHA-256. Exact [upstream source](https://github.com/official-stockfish/Stockfish/tree/sf_19), [license](https://github.com/official-stockfish/Stockfish/blob/sf_19/Copying.txt), build scripts, contributors and neural-network notices remain upstream and in the extracted archive. This is not a ChessLens fork of the engine. |
| [Electron](https://github.com/electron/electron) | MIT-licensed desktop runtime with Chromium and other third-party components under their own terms. The local package includes Electron’s LICENSE and LICENSES.chromium.html. |
| [chess.js 1.4.0](https://github.com/jhlywa/chess.js) | Rules and move validation; BSD-2-Clause, Jeff Hlywa and contributors. See the npm package LICENSE. |
| [pngjs](https://github.com/pngjs/pngjs) / [Playwright](https://github.com/microsoft/playwright) | Development and test dependencies: MIT / Apache-2.0. See the individual packages for their licenses and notices. |
| Chess.com **Neo** pieces | Third-party artwork downloaded to the user’s computer only for optional screen recognition. No redistribution rights are asserted. These images do not appear in the published screenshots, source archive or demo. `npm run setup:study` does not download them. |

Dependency versions and registry integrity checks are recorded in [package-lock.json](package-lock.json). “Private” in npm metadata prevents accidental npm publication; it does not change the license of this public source repository.

**Local packaging is not a grant to redistribute downloaded material.** The `npm run package` command can copy locally installed third-party assets. Do not upload that folder as-is. Any separate binary redistributor must check artwork rights, preserve required notices, and satisfy the GPL’s corresponding-source requirements for GPL components it conveys, including the exact engine build. The official Windows releases instead ship source and fetch dependencies at installation.
