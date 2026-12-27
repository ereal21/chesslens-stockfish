# ChessLens roadmap | January–June 2027

These are proposed development priorities, not shipped features or promised dates. The order favors issues that can silently teach the wrong position. Windows x64, offline study, and post-game fair play stay in scope; online move submission does not.

| Target | Work | What “done” looks like |
| --- | --- | --- |
| January | Make first setup easier to diagnose. | A clean-install test covers both full capture and FEN-only mode; the UI names the missing component and how to restore it. |
| February | Make recognition failures reproducible without sharing the whole desktop. | A contributor can submit a synthetic board fixture; automated cases exercise scaling, orientation, occlusion and castling transitions. |
| March | Import a completed PGN for review. | Replay mainline SAN from a local PGN and step backward or forward without losing castling or en passant rights. Reject malformed input with a useful location. |
| April | Compare candidate lines more easily. | Return to exactly the same root after exploring two alternatives; expose whose turn and which ply the preview represents to keyboard and screen-reader users. |
| May | Add measurable engine and recognition benchmarks. | Publish a repeatable local fixture-based command with machine details and separate cold-start, warm-engine and recapture timings. Avoid universal speed claims. |
| June | Package and test a redistributable Windows build. | Rebuild from a clean checkout, inventory the notices and corresponding source, exclude restricted recognition artwork, and test installation and uninstall on a fresh machine. |

### Shipped toward January: v1.0.1

The offline installation doctor now distinguishes FEN-only and capture readiness. Setup repairs damaged references and Stockfish rather than accepting empty existing files. Clean-install CI checks the study-only path separately before enabling capture. Richer in-app recovery guidance remains open.

### Shipped toward March: v1.1.0

Single-game mainline PGN review is available for standard chess, including custom starting positions. See the [walkthrough](docs/PGN-STUDY.md). Multi-game collections and study variations remain out of scope.

### Shipped: v1.2.0 game reports

The [local game report](docs/GAME-ANALYSIS.md) compares recorded moves to legal alternatives, marks turning points, and gives board-grounded move notes. The next useful evidence is feedback on where a comparison is hard to understand, especially a mate score or a position the engine could not grade. A tiny composed PGN is enough.

### Next study experiment: compare your own candidate

First validate a single selected legal candidate against the recorded and engine moves without implying it is the only correct answer. A future study notebook would need a clear local storage, export and deletion model before adding persistent notes.

## Where to start helping

- Send the smallest **FEN**, move sequence, or synthetic board that reproduces a tracking problem. Avoid real usernames and whole-screen screenshots.
- Describe where keyboard focus goes after selecting a move or returning to the board.
- If you want to work on PGN input or a new piece theme, open a design issue before writing the feature. Include an example, an acceptance test, and the source/license of any artwork.
