const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { renderFixture, images, squaresOf } = require('./fixture');
const { recognize, prepareTemplates } = require('../src/recognition');
const { resolvePosition, describeAnalysis } = require('../src/position');

const templates = prepareTemplates(images);
const castleBoard = turn => 'r3k2r/8/8/8/8/8/8/R3K2R ' + turn + ' KQkq - 6 11';

// Only use generated pixels from our bundled study board; no desktop or network.
for (const turn of ['w', 'b']) for (const san of ['O-O', 'O-O-O']) {
  test('pixels -> legal tracking: ' + turn + ' ' + san + ', including a missed frame', () => {
    const before = castleBoard(turn);
    const game = new Chess(before);
    const cache = [];
    const orientation = san === 'O-O' ? 'b' : 'w';
    function readBoard(highlighted = []) {
      const fixture = renderFixture(game.fen(), { orientation, size: 353, offset: 19,
        pieceScale: 0.96, brightness: 0.91, noise: 3, highlighted });
      const { image, rect } = fixture;
      const selection = { x: rect.x - 3, y: rect.y - 3, width: rect.width + 6, height: rect.height + 6 };
      const read = recognize(image, selection, templates, orientation, cache);
      assert.deepEqual(read.uncertain, [], 'clean enough for automatic tracking');
      assert.deepEqual(Object.fromEntries(Object.entries(read.squares).filter(([, p]) => p)), squaresOf(game.fen()));
      return read.squares;
    }
    const original = readBoard();
    assert.equal(resolvePosition({ squares: original, previousFen: before, tracking: true }).fen, before);
    const first = game.move(san);
    const afterFirst = game.fen();
    const seenFirst = resolvePosition({ squares: readBoard([first.from, first.to]), previousFen: before, tracking: true });
    assert.equal(seenFirst.fen, afterFirst);
    assert.deepEqual(seenFirst.moves, [first.san]);
    const second = game.move(san === 'O-O' ? 'O-O-O' : 'O-O');
    const final = readBoard([second.from, second.to]);
    for (const [previousFen, expected] of [[before, [first.san, second.san]], [afterFirst, [second.san]]]) {
      const tracked = resolvePosition({ squares: final, previousFen, tracking: true });
      assert.equal(tracked.fen, game.fen(), 'both rooks and kings, rights, clocks, and turn must agree');
      assert.deepEqual(tracked.moves, expected);
    }
  });
}

test('illegal king-only animation frame is not recorded as a completed castle', () => {
  const prior = castleBoard('w');
  const squares = squaresOf(prior);
  squares.g1 = squares.e1; delete squares.e1;
  assert.equal(resolvePosition({ previousFen: prior, squares, tracking: true }).unmatched, true);
  const game = new Chess(prior); game.move('O-O');
  const recovered = resolvePosition({ previousFen: prior, squares: squaresOf(game.fen()), tracking: true });
  assert.equal(recovered.fen, game.fen());
  assert.deepEqual(recovered.moves, ['O-O']);
});

test('each selectable study branch replays only its own legal plies', () => {
  const fen = new Chess().fen();
  const lines = [
    ['e2e4','e7e5','g1f3'], ['d2d4','g8f6','c2c4'],
    ['g1f3','d7d5','g2g3'], ['c2c4','e7e5','b1c3'], ['b2b3','d7d5','c1b2']
  ];
  const entries = lines.map((pv, i) => ({ bestmove: pv[0], pv: [...pv, 'a1a8'], depth: 13, score: { type:'cp', value:35-i*10 } }));
  const result = describeAnalysis(fen, { ...entries[0], candidates: entries.slice(1) });
  assert.equal(result.fen, fen);
  assert.equal(result.candidates.length, 5);
  for (const [i, candidate] of result.candidates.entries()) {
    const board = new Chess(fen);
    assert.equal(candidate.rank, i + 1);
    assert.equal(candidate.delta, -10 * i || 0);
    assert.equal(candidate.steps.length, 3, 'illegal tail must not produce a preview position');
    const seen = candidate.steps.map((step, index) => {
      const uci = lines[i][index];
      const move = board.move({ from: uci.slice(0,2), to: uci.slice(2,4) });
      assert.equal(step.from, move.from); assert.equal(step.to, move.to);
      assert.equal(step.color, move.color); assert.equal(step.san, move.san);
      assert.equal(step.fen, board.fen(), 'selected preview is the position after this ply');
      return move.san;
    });
    assert.deepEqual(candidate.line.trim().split(/\s+/), seen);
  }
});
