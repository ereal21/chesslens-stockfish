# ChessLens

**Compare a move with its alternatives, then play through Stockfish’s reply.** ChessLens is a Windows desktop study tool. Start from a saved position (FEN) or select a board in a finished-game replay. Analysis happens on your PC. There are no accounts, API keys, or usage fees.

[Get v1.0.1](https://github.com/ereal21/chesslens-stockfish/releases/tag/v1.0.1) · [Installation](#installation) · [Guide](docs/GUIDE.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md)

## A first study session

1. **Try a sample position**, or open **Settings & position**, paste a FEN, and press **Load FEN**.
2. Select **6 moves**. The first five candidates get numbered badges and different colors; select a row to match its score with its arrow. **Vs best** is the difference from the best score at the same depth, not a verdict on how you played.
3. Under **Explore this line**, press **Next** to see a candidate, the predicted reply, and your follow-up. Click **Original board** to compare a different move from the same position. These are possible continuations, not guaranteed replies or queued premoves.

Try the [two-position castling exercise](docs/CASTLING-LAB.md): the pieces look identical, but only one position allows the king and rook to castle.

## See it in action

![ChessLens showing a local practice position, numbered candidate arrows, and Stockfish evaluations](docs/media/ranked-moves.png)

[Watch the short, silent demonstration](https://github.com/ereal21/chesslens-stockfish/releases/download/v1.0.0/chesslens-demo.mp4) · [See the continuation view](docs/media/continuation.png)

## Installation

**Windows 10/11, x64 Intel or AMD, with [Node.js 24 LTS and npm](https://nodejs.org/en/download).** Minimum Node version: 22.12. Internet is required for the initial downloads; analysis then runs locally.

**Recommended:** Download **ChessLens-v1.0.1-Windows-source.zip** from the [release](https://github.com/ereal21/chesslens-stockfish/releases/tag/v1.0.1), extract the whole ZIP, and double-click **Install ChessLens.cmd** inside the extracted folder. It installs the locked packages, sets up Stockfish, and opens **Chess Capture** (the app window’s name). Use **Start Chess Capture.cmd** next time. This is a source distribution with a Windows launcher, not a signed executable installer.

**Maintainers:** `npm run package` copies local files, including optional third-party artwork, and is for personal use only; do not redistribute its output. For a fresh, artwork-free private candidate, see the [study-only packaging recipe](docs/PRIVATE-STUDY-PACKAGE.md). No public portable binary is provided.

From PowerShell instead:

```powershell
git clone --branch v1.0.1 https://github.com/ereal21/chesslens-stockfish.git
cd chesslens-stockfish
npm.cmd ci
npm.cmd run setup
npm.cmd start
```

**Only want FEN analysis?** Use `npm.cmd run setup:study` instead of `npm.cmd run setup`. It skips third-party recognition images. Samples, piece editing, rankings, and continuations work with the original diagram pieces included here. Run the normal setup and restart if you want to add screen capture later.

**Not sure whether setup finished?** From the extracted folder, run `npm.cmd run doctor`. It checks files locally without launching anything and tells you whether FEN study and screen capture are set up separately. See [repair steps and exit codes](docs/GUIDE.md#check-an-installation-offline).

## Capturing a finished game

- For capture, ChessLens currently recognizes the **Neo** piece theme on a flat board. The study diagram has its own artwork. Choose your display and board orientation, click **Capture**, and outline all 64 squares. Use **Start live** only to follow an allowed practice board or a replay.
- A screenshot cannot reveal castling rights, en passant history, or whose turn it is. Load a full FEN if you have one. Otherwise, check the side and rights before trusting the analysis. Starting at the initial position lets ChessLens follow that history.
- If the board is obscured or between animation frames, ChessLens can flag uncertain squares. Wait for the settled position or correct the preview; clear the position when switching games.
- **Fair play:** no engine assistance during games against other people. ChessLens does not submit moves. Captures normally stay in memory; settings and the selected board rectangle are stored locally.

See the [guide](docs/GUIDE.md) for scores, board capture, troubleshooting and manual Stockfish setup.

## Development

```powershell
npm.cmd ci
npm.cmd run setup
npm.cmd test             # Position, engine protocol, recognition and regression tests
npm.cmd run test:study   # Electron: ranked lines, navigation, and capture recovery on fixtures
```

[Recognition](src/recognition.js) identifies pieces from the selected board; [tracking](src/position.js) reconciles legal positions; the [engine adapter](src/engine.js) speaks UCI to Stockfish. More test commands are in [CONTRIBUTING.md](CONTRIBUTING.md). The [six-month roadmap](ROADMAP.md) explains what comes next and how to tell when it works.

## License and dependencies

ChessLens code, original diagram artwork, documentation and demonstration media: **GPL-3.0-only**, see [LICENSE](LICENSE). Stockfish is a separate GPLv3 program, not written by this project. The installer fetches its pinned official release. Chess.com recognition references are not bundled in the source release or covered by the ChessLens license. See [third-party notices](THIRD_PARTY_NOTICES.md) for component licenses and source links.

Independent project; not affiliated with or endorsed by Chess.com, the Stockfish project, or any chess platform.
