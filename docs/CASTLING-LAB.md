# Same board, different legal moves

Can you tell from the pieces alone whether White can castle? Try these two composed positions in ChessLens. You only need [FEN study mode](../README.md#installation); no screen capture or online game is involved. A **FEN** is a short text description of a chess position. It stores more than the locations of the pieces.

## 1. Find the castle

Open **Settings & position**. Set **Think time** to **2.5 seconds** and the suggested-move selector to **12 moves** so the list can show every legal move in this little position. Paste the following into **FEN position**, click **Load FEN**, and let analysis finish.

```text
4k3/8/8/8/8/8/7P/4K2R w K - 0 42
```

White has a king on **e1**, a rook on **h1**, and a pawn on **h2**; Black has a king on **e8**. Under **Castling still allowed**, **White O-O** is checked. There are **10** legal moves. Find the row labeled **O-O** (kingside castling); its rank and score can vary.

Select that row and click **Next** under **Explore this line**. The white king is now on **g1** and the rook on **f1**. Compare that with **Rf1**: that move would leave the king on e1. Click **Original board** to return to the same starting position. The preview hasn’t changed your pasted FEN.

## 2. Spot what changed

Paste this second FEN and click **Load FEN** again:

```text
4k3/8/8/8/8/8/7P/4K2R w - - 0 42
```

The board looks identical and it is still White’s turn. Can you find the missing move?

<details>
<summary>Check your answer</summary>

The third field changed from **K** to **-**. The first position grants White kingside castling rights; the second grants no castling rights. **White O-O** is now unchecked and there are **9** legal moves. **Rf1** is still legal, but **O-O** is gone.

If a king or rook moves and later returns to its starting square, the corresponding castling right does not return. A screenshot cannot distinguish those histories. For a finished game, import the full FEN if available rather than guessing from the picture.

</details>

**Different result?** First check that you pasted all six FEN fields and selected **12 moves**. If the result still differs, [report the mismatch](https://github.com/ereal21/chesslens-stockfish/issues/new?template=bug_report.md) with your app version, position 1 or 2, and what you expected versus saw. These synthetic positions are enough; no personal screenshots or game history needed.
