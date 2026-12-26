# ChessLens study guide

[Back to installation](../README.md#installation)

## First launch

Extract the Windows source ZIP and double-click **Start ChessLens.cmd**. It sets up PGN/FEN study with a project-local Node runtime; no system Node installation is needed. Next, try the [five-ply PGN walkthrough](PGN-STUDY.md). For optional recognition of a finished-game replay, close ChessLens and double-click **Enable Screen Capture.cmd** in the same folder.

## Stockfish setup

**The installer downloads Stockfish automatically.** The [setup script](../scripts/setup.js) fetches the [official Stockfish 19 Windows x64 universal build](https://github.com/official-stockfish/Stockfish/releases/tag/sf_19), checks the archive’s SHA-256 digest, extracts it under `engine/stockfish/`, and writes `engine/manifest.json`. The app uses that manifest to start the engine over UCI. Nothing needs to be added to your system PATH for Stockfish.

A full installation also downloads 12 optional recognition images into `assets/pieces/`. These third-party downloads and generated binaries are excluded from Git. See [third-party notices](../THIRD_PARTY_NOTICES.md).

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

## Check an installation offline

If you used the one-click launcher and don't have Node on your PATH, rerun **Start ChessLens.cmd**. For a forced repair, close the app and run `& '.\Start ChessLens.cmd' -Repair` in PowerShell from the extracted folder.

Developers: from the source folder run `npm.cmd run doctor` (or `node scripts/doctor.js`). It checks the supported host, the Chess library entry file, Windows executable headers and section extents, the engine manifest, and each decoded Neo PNG. It does not write files, download anything or run binaries. It is not a full integrity scan or a runtime test. Open **Try a sample position** to verify actual engine analysis.

- Exit **0** means the core study files pass; missing capture images are normal after a study-only install. Use `npm.cmd run doctor -- --require-capture` to require all 12 images as well. A failed required check returns **1**; invalid CLI usage returns **2**.
- If Electron or the chess library is incomplete: close ChessLens, run `npm.cmd ci`, then `npm.cmd run setup`.
- If Stockfish alone is incomplete: run `npm.cmd run setup:study`. It retains a structurally valid custom engine, otherwise restores the pinned official build and updates its manifest.
- For missing or damaged references: run `npm.cmd run setup`. Healthy images are reused, and a newly fetched image must decode before replacing the old file. A failed optional download does not stop FEN study. Restart the app after repair.

## First capture

1. Open a solo practice board or a saved game replay. Choose **White** or **Black** in Chess Capture. If needed, set the screen and bottom edge under **Settings & position**.
2. Choose **Capture** for one position or **Start live** for automatic updates. Drag around all 64 squares, check the grid, and click **Use this board**.
3. Pick a move in the list to match its score with its arrow. Set **6 moves** or more to compare the first five ranks if that many legal moves exist.
4. Under **Explore this line**, click a numbered move or use **Next** and **Back** to see the board after each move: first your choice, then the expected reply, then your next move. **Original board** returns to the captured position. This is a hypothetical Stockfish line, not a queued premove or a promise that the opponent will reply that way.

| Board arrow | Candidate rank |
| --- | --- |
| Green | #1, best |
| Blue | #2 |
| Amber | #3 |
| Violet | #4 |
| Rose | #5 |
| Neutral | A later alternative, when selected |

The colors describe rank in the displayed position, not fixed quality or point-loss thresholds. Two differently colored moves can have the same evaluation. Dashed arrows denote opponent moves. **Score** is measured in pawns from the side-to-move perspective. **Vs best** compares scores at the same search depth. If the best move scores +0.45 and an alternative scores +0.15, its difference is −0.30. **M** means forced mate. A dash indicates that a comparison is unavailable. Fewer choices appear when fewer legal moves exist.

## Live tracking and privacy

Use tracking only for solo practice and replay review, not for outside assistance during a game against another player. Live uses a local stream of the selected display without audio and checks the chosen board area. It falls back to repeated screenshots if a stream is unavailable. The app moves aside and pins itself when needed. **Stop live** ends capture and restores the previous window placement and pin setting.

The initial position starts with White. For a first midgame capture, check **Side to move**, castling rights and en passant under **Settings & position**, or load the full FEN. A screenshot cannot recover that history. Starting from the opening lets ChessLens track rights as moves occur. A legal castle is one move: **O-O** (kingside) or **O-O-O** (queenside). The king moves two squares toward the rook, and the rook finishes on the other side of the king; they do not trade their original squares. If a capture lands between the king and rook animations, leave the last confirmed position intact and capture the settled board rather than switching the turn or editing pieces. An isolated screenshot with a king and rook on their original squares does not establish castling rights.

Normal use keeps captures in memory. The app stores your settings and board rectangle locally. Analysis requires no account or cloud service. Developer UI tests can write screenshots to the ignored `test-output/` directory.

## Troubleshooting

| Problem | What to try |
| --- | --- |
| Windows cannot find Node or npm | Use **Start ChessLens.cmd**; it does not depend on either command being on PATH. For manual developer setup, reopen the terminal after installing Node. |
| Setup stopped during a download | Check connectivity to GitHub, npm and Chess.com. Rerun `npm.cmd run setup`. For an interrupted npm install, run `npm.cmd ci` first. |
| Stockfish is missing | Rerun setup. If automatic download fails, use the manual instructions above. Test with **Try a sample position**. |
| Wrong pieces or orange squares | Stop live, use **Show capture**, clear overlays, and check the Neo theme. Click a square to correct it, then **Analyze board**. |
| The board no longer lines up after changing monitor, resolution, zoom or DPI | Click **Change area**, then outline the 64 squares on the intended display again. Capturing a smaller monitor does not depend on the resolution of the larger one. |
| Live lost the position | Keep the board visible. Two quick moves can be reconstructed, but longer gaps may require **Stop live → Reset → Capture**. Use **Change area** if the board moved. |
| The suggestions are for the wrong side | Check the player color, **Bottom of board**, and **Side to move** independently. |
