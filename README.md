# ♞ ChessLens · Stockfish Screen Analyzer

**Turn a visible chessboard into a local Stockfish analysis on Windows.** Capture a position, compare up to 12 legal moves, and follow both sides as you step through a game.

[Download the source ZIP](https://github.com/ereal21/chesslens-stockfish/archive/refs/heads/main.zip) · [Installation](#installation) · [Stockfish setup](#stockfish-setup) · [Troubleshooting](#troubleshooting) · [Report a bug](https://github.com/ereal21/chesslens-stockfish/issues/new/choose)

ChessLens is the project name. The Windows app and launcher are called **Chess Capture**. Use it for solo practice, post-game review, and analysis where engine assistance is allowed.

## What you can do

- **Capture a board** from any connected display. Drag around the 64 squares once and the selection snaps to the grid.
- **Watch a replay** with Start live. The app follows legal moves by both sides, shows the recent moves, and refreshes the analysis when the position changes.
- **Compare moves** with signed scores, differences from the best move, and a continuation for every candidate. Select 3, 6, 8, or 12 options.
- **Review a position** by loading a FEN, correcting a detected piece, or changing the side to move. Pin the compact window beside your board.

## Installation

### What you need

| Requirement | Details |
| --- | --- |
| Windows | Windows 10 or 11 on a 64-bit Intel or AMD PC, with `tar.exe` available |
| Node.js and npm | Install [Node.js 24 for Windows x64](https://nodejs.org/en/download) with npm. The minimum Node version is 22.12.0. |
| Internet for installation | Setup downloads Electron, the Neo recognition images, and Stockfish 19. Analysis runs locally afterward. |
| Board theme | For screen capture, use Chess.com’s **Neo** pieces and a flat board color. The default green board works. |

### Easiest way on Windows

1. Install Node.js using the link above.
2. [Download the project ZIP](https://github.com/ereal21/chesslens-stockfish/archive/refs/heads/main.zip). Right-click it, choose **Extract All**, and open the extracted folder containing `package.json`.
3. Double-click **Install ChessLens.cmd**. It installs the locked dependencies, runs setup and launches the app.
4. Click **Try a sample position**. A move list and arrows confirm the engine is ready.

For later launches, double-click **Start Chess Capture.cmd**. Git, Python, an API key, and a separate Stockfish installation are unnecessary for this route.

### Install from a terminal

With [Git for Windows](https://git-scm.com/download/win) and Node.js installed, run these commands in PowerShell. If you already extracted the ZIP, open a terminal in that folder and start with `npm.cmd ci`.

```powershell
git clone https://github.com/ereal21/chesslens-stockfish.git
cd chesslens-stockfish
npm.cmd ci
npm.cmd run setup
npm.cmd start
```

## Stockfish setup

**The installer downloads Stockfish automatically.** The [setup script](scripts/setup.js) fetches the [official Stockfish 19 Windows x64 universal build](https://github.com/official-stockfish/Stockfish/releases/tag/sf_19), checks the archive’s SHA-256 digest, extracts it under `engine/stockfish/`, and writes `engine/manifest.json`. The app uses that manifest to start the engine over UCI. Nothing needs to be added to your system PATH for Stockfish.

Setup also installs Electron and downloads 12 Neo PNGs into `assets/pieces/`. These third-party downloads and generated binaries are excluded from Git. See [third-party notices](THIRD_PARTY_NOTICES.md).

<details>
<summary>Manual Stockfish download if the automatic download fails</summary>

1. Download the [official Windows x64 ZIP](https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-windows-x86-64-universal.zip) to the project folder. Keep the original file name.
2. In PowerShell, from the project folder, verify and extract the archive with the commands below.

```powershell
$archive = 'stockfish-windows-x86-64-universal.zip'
$expected = '3c8bf1f9ea66a09350a40df4f632288285ac206d99f33ab5842c408fc30b48a7'
if ((Get-FileHash $archive -Algorithm SHA256).Hash -ne $expected) { throw 'Stockfish checksum mismatch' }
Expand-Archive -LiteralPath $archive -DestinationPath engine -Force
@{
  version = '19'
  executable = 'stockfish/stockfish-windows-x86-64-universal.exe'
  source = 'https://github.com/official-stockfish/Stockfish/tree/sf_19'
} | ConvertTo-Json | Set-Content -Encoding ascii engine/manifest.json
npm.cmd run setup
npm.cmd start
```

</details>

## First capture

1. Open a practice board or game replay. Choose **White** or **Black** in Chess Capture. If needed, set the screen and bottom edge under **Settings & position**.
2. Choose **Capture** for one position or **Start live** for automatic updates. Drag around all 64 squares, check the grid, and click **Use this board**.
3. Pick a move in the list to emphasize its arrow and see the expected reply. The board heading shows whose turn it is.

| Board arrow | Meaning |
| --- | --- |
| 🟢 Green | Best, ranked first |
| 🔵 Blue | Good, ranked second |
| 🟠 Amber | Mid, ranked third |
| 🟣 Purple | A selected alternative below the top three |
| 🔴 Red | Opponent suggestions |

The labels describe rank. **Score** is measured in pawns from the side-to-move perspective. **Vs best** compares scores at the same search depth. If the best move scores +0.45 and an alternative scores +0.15, its difference is −0.30. **M** means forced mate. A dash indicates that a comparison is unavailable. Fewer choices appear when fewer legal moves exist.

## Live tracking and privacy

Live uses a local stream of the selected display without audio and checks the chosen board area. It falls back to repeated screenshots if a stream is unavailable. The app moves aside and pins itself when needed. **Stop live** ends capture and restores the previous window placement and pin setting.

The initial position starts with White. For a first midgame capture, check **Side to move**, castling rights and en passant under **Settings & position**, or load the full FEN. A screenshot cannot recover that history. Starting from the opening lets ChessLens track rights as moves occur.

Normal use keeps captures in memory. The app stores your settings and board rectangle locally. Analysis requires no account or cloud service. Developer UI tests can write screenshots to the ignored `test-output/` directory.

## Troubleshooting

| Problem | What to try |
| --- | --- |
| Windows cannot find Node or npm | Reopen the terminal after installation. Check `node --version` and `npm.cmd --version`. |
| Setup stopped during a download | Check connectivity to GitHub, npm and Chess.com. Rerun `npm.cmd run setup`. For an interrupted npm install, run `npm.cmd ci` first. |
| Stockfish is missing | Rerun setup. If automatic download fails, use the manual instructions above. Test with **Try a sample position**. |
| Wrong pieces or orange squares | Stop live, use **Show capture**, clear overlays, and check the Neo theme. Click a square to correct it, then **Analyze board**. |
| Live lost the position | Keep the board visible. Two quick moves can be reconstructed, but longer gaps may require **Stop live → Reset → Capture**. Use **Change area** if the board moved. |
| The suggestions are for the wrong side | Check the player color, **Bottom of board**, and **Side to move** independently. |

## Development

Run these commands after setup from the project folder.

| Command | Purpose |
| --- | --- |
| `npm.cmd test` | Run position, recognition, and Stockfish tests |
| `npm.cmd run test:vision` | Test browser-rendered boards at several sizes and orientations |
| `npm.cmd run test:ui` | Exercise desktop capture, editing and analysis |
| `npm.cmd run test:live` | Follow a moving desktop test board through captures, castling and interruptions |
| `npm.cmd run package` | Create the portable folder at `dist/Chess Capture/` |

The desktop tests need an unlocked Windows session. Keep the full portable folder together when moving your local build.

[Recognition](src/recognition.js) reads the grid and pieces. [Position tracking](src/position.js) validates legal moves with chess.js. The [engine adapter](src/engine.js) communicates with Stockfish. The [Windows workflow](.github/workflows/windows.yml) installs dependencies, runs the test suite, and checks packaging.

Read [CONTRIBUTING.md](CONTRIBUTING.md) to report a problem or propose a change. ChessLens is independent of Chess.com and the Stockfish project.
