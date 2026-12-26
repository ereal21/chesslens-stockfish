# One game, three special moves

A pawn seems to capture an empty square. Can you tell which piece it took? Replay this original five-ply study to see castling, en passant and promotion in one miniature game. PGN (Portable Game Notation) records the moves; the `FEN` header supplies the initial arrangement. No board capture or online game is needed.

## Import the study

In ChessLens, select **Import PGN**. Choose [quiet-rook.pgn](../examples/quiet-rook.pgn) from the extracted project, or paste the entire block below. Select **Review game**.

```pgn
[Event "Quiet rook: a composed three-move study"]
[SetUp "1"]
[FEN "r3k3/3p2P1/8/4P3/6B1/8/8/4K2R w K - 0 1"]
[Result "1-0"]

1. O-O d5 2. exd6 Ra7 3. g8=Q# 1-0
```

You should start **before** the first move, with White's king on e1 and rook on h1. If you see the normal 32-piece opening instead, check that you included both the `SetUp` and `FEN` headers.

## Stop at the disappearing pawn

Use the **game** navigation, not the Stockfish line preview:

| Press | Recorded move | What to look for |
| --- | --- | --- |
| Next | 1. O-O | King's-side castling: White's king moves from e1 to g1 **and** the rook moves from h1 to f1. |
| Next | 1...d5 | Black's pawn moves two squares from d7 to d5. White now has one turn to capture it en passant. |
| Next | 2. exd6 | White's e5-pawn lands on **d6**; the captured black pawn disappears from **d5**, not d6. |
| Next | 2...Ra7 | Black's rook goes from a8 to a7. White's g7-pawn is one step from promotion. |
| Next | 3. g8=Q# | The pawn becomes a white queen on g8. The queen checks the king along the eighth rank; the bishop on g4, pawn on d6 and rook on f1 guard d7, e7 and f7. Checkmate. |

**Try it backward.** At the end, press **Previous** once: the queen should become a pawn back on g7. Jump to **1...d5** with the move selector, then step forward again. Which square is empty after en passant? Use **Start** to return to the composed position, not the standard opening.

## What was played vs. what could have been played

Stop at **1...d5** and select **Analyze board**. The engine lines are suggestions from that position, not the moves recorded in the PGN. Explore a candidate under **Explore this line**, then use **Original board** to return to the position after d5. The next recorded game move is still **2. exd6**, regardless of Stockfish's ranking.

Use **Close study** if you want to keep the selected position as a FEN and leave PGN navigation. For a real post-game review, import one finished game at a time. If something behaves differently in this exercise, [report the step and expected versus actual result](https://github.com/ereal21/chesslens-stockfish/issues/new?template=bug_report.md). This sample is enough to reproduce the problem; there is no need to share a personal game or desktop screenshot.
