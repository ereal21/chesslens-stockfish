const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { resolvePosition, validatePosition, describeAnalysis } = require('../src/position');
const { squaresOf } = require('./fixture');

test('opening board establishes castling rights and White to move', () => {
  const result = resolvePosition({ squares: squaresOf(new Chess().fen()), turn: 'b' });
  assert.equal(result.fen, new Chess().fen());
});
test('two-move tracking preserves castling rights and en passant', () => {
  const game = new Chess('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
  game.move('a6'); game.move('e5');
  const previousFen = game.fen();
  game.move('d5');
  const result = resolvePosition({ squares: squaresOf(game.fen()), turn: 'w', previousFen });
  assert.equal(result.fen, game.fen());
  assert.equal(result.fen.split(' ')[3], 'd6');
});
test('castling cannot reappear after a rook moves away and back', () => {
  const game = new Chess('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1');
  game.move('Rh2'); game.move('Kd7');
  const previousFen = game.fen();
  game.move('Rh1'); game.move('Ke8');
  const result = resolvePosition({ squares: squaresOf(game.fen()), turn: 'w', previousFen });
  assert.equal(result.fen, game.fen());
  assert.equal(result.fen.split(' ')[2], 'Q');
});
test('midgame first capture is conservative about invisible history', () => {
  const fen = 'r3k2r/ppp2ppp/2n1bn2/3pp3/3PP3/2N1BN2/PPP2PPP/R3K2R w KQkq - 0 8';
  const result = resolvePosition({ squares: squaresOf(fen), turn: 'w' });
  assert.equal(result.fen.split(' ')[2], '-');
  assert.match(result.note, /unknown/);
  const corrected = resolvePosition({ squares: squaresOf(fen), turn: 'w', castling: 'KQkq', overrideState: true });
  assert.equal(corrected.fen.split(' ')[2], 'KQkq');
});
test('rejects invalid kings, impossible turn and nonexistent castling rook', () => {
  assert.throws(() => validatePosition('8/8/8/8/8/8/4k3/4K3 w - - 0 1'), /next to each other/);
  assert.throws(() => validatePosition('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1'), /just moved is in check/);
  assert.throws(() => validatePosition('4k3/8/8/8/8/8/8/4K3 w K - 0 1'), /Castling/);
});
test('formats promotions and recognizes checkmate', () => {
  const result = describeAnalysis('4k3/P7/8/8/8/8/8/4K3 w - - 0 1', { bestmove: 'a7a8q', pv: ['a7a8q'] });
  assert.equal(result.san, 'a8=Q+');
  assert.match(result.description, /promote to queen/);
  const game = new Chess(); ['f3', 'e5', 'g4', 'Qh4#'].forEach(move => game.move(move));
  assert.equal(describeAnalysis(game.fen(), { bestmove: '(none)' }).title, 'Checkmate');
});
test('rejects en passant targets without the just-moved pawn', () => {
  assert.throws(() => validatePosition('4k3/8/8/8/8/8/8/4K3 w - d6 0 1'), /en passant/);
  assert.doesNotThrow(() => validatePosition('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1'));
});

test('live tracking follows both turns and refuses an impossible jump', () => {
  const game = new Chess();
  let previousFen = game.fen();
  for (const move of ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4']) {
    game.move(move);
    const tracked = resolvePosition({ tracking:true, previousFen, squares:squaresOf(game.fen()), turn:'b' });
    assert.equal(tracked.fen, game.fen());
    assert.deepEqual(tracked.moves, [move]);
    previousFen = tracked.fen;
  }
  const wrong = squaresOf(game.fen());
  delete wrong.e1;
  assert.equal(resolvePosition({ tracking:true, previousFen, squares:wrong }).unmatched, true);
});
test('live mode recovers two rapid moves including castling', () => {
  const game = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  const previousFen = game.fen();
  game.move('O-O'); game.move('O-O-O');
  const tracked = resolvePosition({ tracking:true, previousFen, squares:squaresOf(game.fen()) });
  assert.equal(tracked.fen, game.fen());
  assert.deepEqual(tracked.moves, ['O-O', 'O-O-O']);
});
test('candidate differences compare like scores and each alternative has its own continuation', () => {
  const result = describeAnalysis(new Chess().fen(), {
    bestmove:'e2e4', score:{type:'cp',value:25}, depth:14, pv:['e2e4','e7e5'],
    candidates:[
      {bestmove:'d2d4', score:{type:'cp',value:-5}, depth:14, pv:['d2d4','g8f6']},
      {bestmove:'g1f3', score:{type:'cp',value:-8}, depth:13},
      {bestmove:'c2c4', score:{type:'mate',value:-8}, depth:14}
    ]
  });
  assert.deepEqual(result.candidates.map(c => c.delta), [0,-30,null,null]);
  assert.equal(result.candidates[1].line, 'd4  Nf6');
});
