# Two checks, two different results

White has a king on **f6** and queen on **g6**. Black has only a king on **h8**. Both **Qg7** and **Qg8** give check. Which one would you play, and what can Black do next?

This original two-ply study gives you a whole game to review in a few seconds. Everything runs on your PC. Use the same workflow later with a **finished** game of your own.

## 1. Load a game, not just a diagram

Select **Import PGN**, choose [missed-mate.pgn](../examples/missed-mate.pgn) from the extracted project, then select **Review game**. Alternatively, paste the entire block:

```pgn
[Event "The unguarded check: a composed study"]
[SetUp "1"]
[FEN "7k/8/5KQ1/8/8/8/8/8 w - - 0 1"]
[Result "1/2-1/2"]

1. Qg8+ Kxg8 1/2-1/2
```

A **FEN** specifies one position, including whose turn it is; it cannot tell you the moves that led there. A **PGN** records the moves. Here the PGN's FEN header tells ChessLens to start from this three-piece diagram rather than the standard opening.

## 2. Compare the move played to the move available

Select **Review whole game**. When the [report](media/game-report.png) appears, inspect White's **1. Qg8+** and Black's **1...Kxg8**.

| Recorded move | What is true on the board? | What to learn |
| --- | --- | --- |
| **1. Qg8+** | The queen checks from g8, but the king on f6 does not defend g8. Black has exactly one legal reply. | A check is not automatically a good move. Before giving it, ask whether the checking piece is safe. |
| **1...Kxg8** | Black captures the queen. Only two kings remain; checkmate is impossible and the game is drawn. | A forced recapture is not a second missed opportunity. The decisive choice was White's previous move. |

Now compare **1. Qg7#**, the move White *could* have played. The king on f6 guards g7. The queen checks h8 and covers both escape squares g8 and h7. Black cannot capture, block or run: checkmate. A plus sign (`+`) means check; a hash (`#`) means checkmate. These are board facts, not an engine opinion.

**Try it:** select the first move in the report to see the position *after* Qg8+. Go back to the starting position and select **Analyze board** to explore the alternative; **Original board** returns to the selected game position. An engine line is hypothetical: it never changes the two moves recorded above.

**Try it again without the hint:** choose **Practice turning points**, then **White** under **Practice as**. The drill returns you to the position *before* White moved. Enter `Qg7#` (or `g6g7`) and select **Check move**. Use **Reveal engine line** to compare with the move you recorded and **Done** to return to the game.

## 3. Read the report without guessing what the score means

- **Move comparison:** compare what the same player could get from the same starting position. A loss of 100 centipawns is about one pawn of *estimated positional value*, not necessarily a pawn taken from the board. Move grades describe the engine's estimate at its search budget; they are not ratings or win probabilities.
- **White's evaluation:** the graph uses one point of view throughout. Positive favors White, negative favors Black. For Black, moving the evaluation from +1.0 to +3.0 makes things **worse**, even though the number rises.
- **Mate is not a pawn score.** In this sample one line wins by force and the recorded move draws. There is no sensible exact number of pawns lost between the two. **M1** means mate in one move. The recorded Qg8+ is a **Forced draw**: Kxg8 is the sole reply and leaves only kings. The **Draw** row for Black shows the position where that result is reached. The proof comes from legal moves, not a shallow score close to zero.
- **Partial or unscored positions:** cancelling stops further analysis. A missing comparison is not a good move, a mistake or an evaluation of zero. Short searches can miss tactics; check the line on the board.

### Try a numerical swing

For a contrast with the missed mate, import this second miniature. White resigns after Black captures the queen: the PGN's `0-1` records the result, but the final position is **not** checkmate.

```pgn
[Event "The loose queen: a composed study"]
[SetUp "1"]
[FEN "3q1rk1/5ppp/8/8/4p3/8/3Q1PPP/5RK1 w - - 0 1"]
[Result "0-1"]

1. Qd3 exd3 0-1
```

Look at White's **1. Qd3**. The black pawn on e4 can now capture the queen on d3; the second recorded move shows exactly that. Black's queen on d8 can also capture on d3. If Stockfish shows **Qxd3**, that is an alternative, not a mistake in the PGN: the **Move report** still records **exd3**. A short local search strongly preferred keeping the queen and reported a large centipawn loss. Don't memorize its exact number or candidate: search depth can change both. The checkable lesson is simpler: *what enemy pawn attacks my queen's destination?*

For a longer game, use **Next turning point** to find a candidate for study rather than memorizing a list of labels. Before looking at the suggested line, write down the reply you expected. Then step through the actual reply and compare it with your prediction.

To keep your notes, select **Export review**. Read the Markdown preview before copying or saving it: game headers and player names are omitted, but the chess moves themselves remain. Nothing is published by exporting.

If the study behaves differently on your machine, [report the step and expected versus actual result](https://github.com/ereal21/chesslens-stockfish/issues/new?template=bug_report.md). This sample is sufficient; don't attach a private PGN or desktop screenshot.
