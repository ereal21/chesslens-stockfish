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

for (const color of ['w', 'b']) for (const notation of ['O-O', 'O-O-O']) {
  test('recapture and live legal ' + color + ' ' + notation + ' even when the displayed turn is stale', () => {
    const game = new Chess('r3k2r/8/8/8/8/8/8/R3K2R ' + color + ' KQkq - 7 11'), start = game.fen();
    game.move(notation);
    for (const tracking of [false, true]) {
      const match = resolvePosition({ tracking, previousFen: start, turn: color, squares: squaresOf(game.fen()) });
      assert.equal(match.fen, game.fen());
      assert.deepEqual(match.moves, [notation]);
    }
    const rookGame = new Chess(start);
    rookGame.move(notation === 'O-O' ? 'Rf' + (color === 'w' ? '1' : '8') : 'Rd' + (color === 'w' ? '1' : '8'));
    const partial = resolvePosition({ tracking: true, previousFen: start, squares: squaresOf(rookGame.fen()) });
    assert.equal(partial.castleIntermediate, true);
    assert.equal(partial.castleBaseFen, start);
    assert.equal(partial.fen, rookGame.fen(), 'rook-alone is also a legal move if it persists');
  });
}
test('without rights or across an attacked square an apparent castle is not accepted', () => {
  for (const start of ['4k3/8/8/8/8/8/8/4K2R w - - 0 1',
                        'k4r2/8/8/8/8/8/8/4K2R w K - 0 1']) {
    const squares = squaresOf(start);
    delete squares.e1; delete squares.h1;
    squares.g1 = 'wk'; squares.f1 = 'wr';
    assert.equal(resolvePosition({ tracking:true, previousFen:start, squares }).unmatched, true);
    assert.throws(() => resolvePosition({ previousFen:start, squares }), /does not permit that castle/);
    const rook = new Chess(start); rook.move('Rf1');
    assert.equal(resolvePosition({ tracking:true, previousFen:start, squares:squaresOf(rook.fen()) }).castleIntermediate, undefined);
  }
});
test('unknown initial history ignores unconfirmed controls; identical boards preserve real clocks and rights', () => {
  const start = '4k3/8/8/8/8/8/8/4K2R b - - 13 30', squares = squaresOf(start);
  assert.match(resolvePosition({ tracking:true, squares, castling:'K', ep:'a6' }).fen, / w - - 0 1$/);
  assert.equal(resolvePosition({ previousFen:start, squares, turn:'w' }).fen, start);
});
test('ambiguous two-ply histories are not guessed when a promoted piece was immediately captured', () => {
  const game = new Chess('r7/4P2k/8/8/8/8/8/4K3 w - - 0 1'), start = game.fen();
  game.move('e8=N'); game.move('Rxe8+');
  const squares = squaresOf(game.fen());
  const match = resolvePosition({ previousFen:start, squares, tracking:true });
  assert.equal(match.unmatched, true); assert.equal(match.ambiguous, true);
  assert.equal(match.fen, undefined);
  assert.throws(() => resolvePosition({ previousFen:start, squares }), /More than one/);
});
test('replayable branch starts with its candidate and returns legal SAN, coordinates, turn, post-ply state', () => {
  const game = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 7 15'), start = game.fen();
  const result = describeAnalysis(start, { bestmove:'e1g1', pv:['e1g1','e8c8','a1c1','invalid','h8h7'],
    candidates:[{bestmove:'a1b1',pv:['e1g1','e8c8']},{bestmove:'e1c1q'},{bestmove:'a1b1'}] });
  const expected = ['O-O','O-O-O','Rac1+'];
  const branch = result.candidates[0];
  assert.equal(branch.steps.length, expected.length);
  for (const [i,san] of expected.entries()) {
    const move = game.move(san);
    assert.deepEqual(branch.steps[i], { san:move.san, from:move.from, to:move.to, color:move.color, fen:game.fen() });
  }
  assert.equal(result.candidates.length, 2);
  assert.deepEqual(result.candidates[1].steps.map(s => s.san), ['Rb1'], 'mismatched PV root must not be joined to another move');
  assert.equal(result.line, 'O-O  O-O-O  Rac1+');
});
test('missing depth, nonfinite scores and bounded scores never receive a fabricated centipawn difference', () => {
  for (const [best, alt] of [
    [{ score:{type:'cp',value:42} }, { score:{type:'cp',value:0} }],
    [{ depth:14,score:{type:'cp',value:Infinity} }, { depth:14,score:{type:'cp',value:1} }],
    [{ depth:14,score:{type:'cp',value:0} }, { depth:14,score:{type:'cp',value:1,upperbound:true} }]
  ]) {
    const result = describeAnalysis(new Chess().fen(), { ...best, bestmove:'e2e4', candidates:[{ ...alt,bestmove:'d2d4' }] });
    assert.equal(result.candidates[1].delta, null);
  }
});

test('if a move was missed, hold a rook-first frame on the second ply without losing the old rights', () => {
  const game = new Chess('4k2r/7p/8/8/8/8/P7/4K3 w k - 0 1'), start = game.fen();
  game.move('a4'); const intermediate = new Chess(game.fen()); intermediate.move('Rf8');
  const pending = resolvePosition({ tracking:true,previousFen:start,squares:squaresOf(intermediate.fen()) });
  assert.equal(pending.castleIntermediate, true);
  assert.equal(pending.castleBaseFen, game.fen());
  assert.deepEqual(pending.moves, ['a4','Rf8']);
  game.move('O-O');
  const complete = resolvePosition({ tracking:true,previousFen:start,squares:squaresOf(game.fen()) });
  assert.equal(complete.fen, game.fen());
  assert.deepEqual(complete.moves, ['a4','O-O']);
});


test('missing pawns bound required promotions for both White and Black capture results', () => {
  for (const rank of ['RQBQKBNR', 'RNBQKBNR']) {
    const other = rank === 'RQBQKBNR' ? 'rnbqkbnr' : 'rqbqkbnr';
    const fen = other + '/pppppppp/8/8/8/8/PPPPPPPP/' + rank + ' w KQkq - 0 1';
    assert.throws(() => validatePosition(fen), /more promotions than missing pawns/);
    assert.throws(() => resolvePosition({ squares:squaresOf(fen), turn:'w' }), /more promotions than missing pawns/);
  }
  const combined = 'k7/8/8/8/8/8/1PPPPPPP/NNNQKQ2 w - - 0 1';
  assert.throws(() => validatePosition(combined), /more promotions than missing pawns/);
});

test('same-color bishops require promotions even if the other original bishop is gone', () => {
  const eightPawns = 'k7/8/8/8/8/4B3/PPPPPPPP/2B1K3 w - - 0 1';
  assert.throws(() => validatePosition(eightPawns), /more promotions than missing pawns/);
  assert.doesNotThrow(() => validatePosition(eightPawns.replace('PPPPPPPP', '1PPPPPPP')));
});

test('legally promoted queens, rooks, bishops and knights remain valid', () => {
  const start = '7k/P7/8/8/8/8/1PPPPPPP/RNBQKBNR w - - 0 1';
  for (const promotion of ['q', 'r', 'b', 'n']) {
    const game = validatePosition(start);
    game.move({from:'a7',to:'a8',promotion});
    assert.doesNotThrow(() => validatePosition(game.fen()));
    assert.doesNotThrow(() => resolvePosition({squares:squaresOf(game.fen()),turn:'b'}));
  }
});
