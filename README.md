# ChessLens

**Find the move that changed your game, then see what you could have played instead.** ChessLens is a Windows desktop study tool. Review a completed game (PGN), start from a saved position (FEN), or select a board in a finished-game replay. Analysis happens on your PC. There are no accounts, API keys, or usage fees.

**[Download for Windows x64 (ZIP)](https://github.com/ereal21/chesslens-stockfish/releases/download/v1.2.0/ChessLens-v1.2.0-Windows-source.zip)** | [Release notes](https://github.com/ereal21/chesslens-stockfish/releases/tag/v1.2.0) · [Installation](#installation) · [Guide](docs/GUIDE.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md)

## A first study session

1. **Try a sample position**, or open **Settings & position**, paste a FEN, and press **Load FEN**.
2. Select **6 moves**. The first five candidates get numbered badges and different colors; select a row to match its score with its arrow. **Vs best** is the difference from the best score at the same depth, not a verdict on how you played.
3. Under **Explore this line**, press **Next** to see a candidate, the predicted reply, and your follow-up. Click **Original board** to compare a different move from the same position. These are possible continuations, not guaranteed replies or queued premoves.

Try the [two-position castling exercise](docs/CASTLING-LAB.md): the pieces look identical, but only one position allows the king and rook to castle.

## Review a completed game (PGN)

Choose **Import PGN**, paste one game or choose a local UTF-8 file, then **Review game**. Use **Previous**, **Next**, or the move dropdown to step through the recorded game. Choose **Review whole game** for a local move-by-move report, or **Analyze board** to explore one position. The engine's **Original board** returns to the selected game ply. **Close study** keeps its position as a standalone FEN.

### Find your turning point

Try the [two-check puzzle](docs/GAME-ANALYSIS.md) with [missed-mate.pgn](examples/missed-mate.pgn). White can give two different queen checks. One ends the game; the other loses the queen and draws. Can you tell which before opening the report?

- **Jump to a move** by clicking its point on the evaluation graph or selecting a row. The board shows the position actually played.
- **Compare the two lines**: see the recorded move, the engine choice, possible replies, and notes verified against the legal position. Graph values are from White’s perspective; the side-by-side comparison is from the mover’s.
- **Find what to practice**: per-side counts include unscored moves. **Next turning point** visits up to three large swings. Mate is not converted into centipawns.
- **Practice turning points** hides the report and shows the position *before* the move. Try a move in chess notation or by choosing two squares. Reveal the reference line when you want it. Other legal moves aren’t assumed bad just because Stockfish preferred a different move.
- **Export review** previews a Markdown report before you copy it or save it to a file. Names, file paths and PGN comments aren’t included, but the chess moves still are.
- Choose **Quick** or **Deeper**. Cancel a long review without losing finished rows, or restart. One pasted FEN gives you **Position notes**, including material, check and legal moves, without inventing a game history.

Try the [five-ply walkthrough](docs/PGN-STUDY.md) with the [synthetic example PGN](examples/quiet-rook.pgn). No screen capture is required. Only the main line is replayed; headers, annotations and variations are not displayed or saved. Supports standard chess, one game, up to 256 KiB and 1,024 half-moves.

![A local ChessLens game report showing how White missed mate in one, with a drawn recorded line and a winning alternative](docs/media/game-report.png)

## See it in action

![ChessLens showing a local practice position, numbered candidate arrows, and Stockfish evaluations](docs/media/ranked-moves.png)

[Watch the short, silent demonstration](https://github.com/ereal21/chesslens-stockfish/releases/download/v1.0.0/chesslens-demo.mp4) · [See the continuation view](docs/media/continuation.png)

## Installation

**Windows 10/11, x64 Intel or AMD. No global Node.js installation or admin rights required.**

1. [Download the Windows source ZIP](https://github.com/ereal21/chesslens-stockfish/releases/download/v1.2.0/ChessLens-v1.2.0-Windows-source.zip).
2. In File Explorer, right-click the ZIP, choose **Extract All**, and open the extracted folder.
3. Double-click **Start ChessLens.cmd**. The first run downloads and verifies a project-local Node runtime, installs locked dependencies, and sets up the engine. Keep the window open until the app starts. Later, use the same launcher from the same folder.

The default is **study only**: no external piece artwork is downloaded. To add optional screen recognition for finished-game replays later, double-click **Enable Screen Capture.cmd** in the same folder (or use `-EnableCapture` with the launcher).

Internet is required for the initial downloads; PGN review and analysis run locally afterward. Keep the extracted folder somewhere writable. The Node runtime is kept in `.chesslens-runtime/` beside the source; the launcher does not install it system-wide. This is a source distribution with a local setup launcher, not a signed Windows installer.

**Maintainers:** `npm run package` copies local files, including optional third-party artwork, and is for personal use only; do not redistribute its output. For a fresh, artwork-free private candidate, see the [study-only packaging recipe](docs/PRIVATE-STUDY-PACKAGE.md). No public portable binary is provided.

For developers with Node.js 24 LTS and npm already installed (minimum Node 22.12), the manual workflow is:

```powershell
git clone --branch v1.2.0 https://github.com/ereal21/chesslens-stockfish.git
cd chesslens-stockfish
npm.cmd ci
npm.cmd run setup
npm.cmd start
```

**Only want PGN and FEN study?** Use `npm.cmd run setup:study` instead of `npm.cmd run setup`. It skips third-party recognition images. Samples, piece editing, rankings, and continuations work with the original diagram pieces included here. Run the normal setup and restart if you want to add screen capture later.

**Not sure whether setup finished?** Run `& '.\Start ChessLens.cmd' -NoLaunch` from PowerShell in the extracted folder to complete setup and print a readiness report without opening the app. Developers with Node installed can instead run `npm.cmd run doctor`. It checks files locally without launching anything and tells you whether FEN study and screen capture are set up separately. See [repair steps and exit codes](docs/GUIDE.md#check-an-installation-offline).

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
