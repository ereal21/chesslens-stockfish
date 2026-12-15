const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Chess } = require('chess.js');
const { analyse, shutdown } = require('../src/engine');
const { describeAnalysis } = require('../src/position');
test('real Stockfish finds mate in one and returns a legal move', async () => {
  const fen = '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1';
  const result = await analyse(path.resolve(__dirname, '..'), fen, 400);
  const description = describeAnalysis(fen, result);
  assert.match(description.san, /#$/);
  const board = new Chess(fen); board.move(description.san);
  assert.ok(board.isCheckmate());
});

test('real Stockfish changes the number of distinct legal options between searches', async () => {
  const root = path.resolve(__dirname, '..');
  const game = new Chess();
  game.move('e4');
  for (const count of [12, 6, 3]) {
    const result = describeAnalysis(game.fen(), await analyse(root, game.fen(), 500, count));
    assert.equal(new Set(result.candidates.map(m => m.san)).size, count);
    for (const move of result.candidates) {
      assert.ok(game.moves().includes(move.san));
      assert.ok(move.score && move.depth > 0);
    }
  }
});
test.after(shutdown);
