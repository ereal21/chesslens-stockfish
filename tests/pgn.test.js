'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess, DEFAULT_POSITION } = require('chess.js');
const { parsePgn, MAX_PGN_BYTES, MAX_PGN_PLIES } = require('../src/pgn');

const game = text => parsePgn(text);
const last = text => game(text).moves.at(-1);
const setup = (fen, text) => '[SetUp "1"]\n[FEN "' + fen + '"]\n\n' + text;
test('annotated movetext becomes only the legal mainline; headers and raw notes do not escape', () => {
  const text = '\uFEFF% ignored source line\r\n[Event "Secret \\"name\\""]\r\n[Result "1/2-1/2"]\r\n\r\n' +
    '1.e4$1 { private (notes) } e5!? (1... c5 (1...e6) 2.Nf3) 2.Nf3 ; foo 1-0 ( )\r\n2... Nc6 1/2-1/2';
  const review = game(text);
  assert.deepEqual(Object.keys(review).sort(), ['moves','result','startFen']);
  assert.equal(review.startFen, DEFAULT_POSITION);
  assert.equal(review.result,'1/2-1/2');
  assert.deepEqual(review.moves.map(m=>[m.san,m.color,m.moveNumber]), [['e4','w',1],['e5','b',1],['Nf3','w',2],['Nc6','b',2]]);
  assert.equal(review.moves[3].fen, 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3');
  assert.doesNotMatch(JSON.stringify(review), /Secret|private|notes|foo/);
});

test('castling moves both king and rook, updating rights, turn and clocks', () => {
  const m = last('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.0-0!? *');
  assert.deepEqual([m.san,m.from,m.to], ['O-O','e1','g1']);
  assert.equal(m.fen, 'r1bqkb1r/1ppp1ppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1 b kq - 3 5');
});

test('an actual en passant right appears at d6 and its subsequent capture removes d5', () => {
  const m = game('1.e4 a6 2.e5 d5 3.exd6 *').moves;
  assert.equal(m[3].fen.split(' ')[3], 'd6');
  assert.equal(m[4].fen, 'rnbqkbnr/1pp1pppp/p2P4/8/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 3');
});

test('black-to-move FEN starts at its fullmove; underpromotion retained', () => {
  const fen='4k3/8/8/8/8/8/p7/4K3 b - - 0 31';
  const review=game(setup(fen,'31...a1=N 32.Kd2 *'));
  assert.equal(review.startFen,fen);
  assert.deepEqual(review.moves[0], {san:'a1=N',from:'a2',to:'a1',color:'b',fen:'4k3/8/8/8/8/8/8/n3K3 w - - 0 32',moveNumber:31});
  assert.equal(review.moves[1].moveNumber,32);
});

test('SAN checks, checkmate, missing or declared markers, and common ellipses', () => {
  assert.equal(last('1.f3 e5 2.g4 Qh4# 0-1').san,'Qh4#');
  assert.equal(game('1.e4 1. ... e5').result,'*');
  assert.equal(game('[Result "1-0"]\n1.e4').result,'1-0');
  assert.equal(game('1.e4 {note} 1...e5 * {trailing note}').moves.length,2);
});

test('mainline plies replay to the same legal FEN at every step', () => {
  const text='1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7 6.Re1 b5 7.Bb3 d6 8.c3 O-O';
  const review=game(text), c=new Chess(review.startFen);
  for (const m of review.moves) { assert.equal(c.turn(),m.color); assert.equal(c.moveNumber(),m.moveNumber); c.move(m.san); assert.equal(c.fen(),m.fen); }
});

test('invalid inputs never include raw tags, moves or comments in an error', () => {
  const sensitive='SENSITIVE_INVALID_TEXT';
  for (const s of ['1.e4 '+sensitive, '['+sensitive+' "unterminated', '[FEN "'+sensitive+'"]\n1.e4', '1.e4 {'+sensitive]) {
    assert.throws(()=>game(s), e=>e.message.length<180 && !e.message.includes(sensitive) && /line \d+, column \d+/.test(e.message));
  }
  assert.throws(()=>game('1.e4 e5\n2.Bh6'), /line 2, column 1: Invalid or illegal SAN at 2\. \(White/);
});

test('reject invalid, malformed or unsupported movetext without returning partial game', () => {
  for (const s of ['', ' \t', null, {value:'1.e4'}, '[Event "x"]', '1-0', '1.e4 )', '1.e4 (1...c5', '1.e4 }', '1.e4 $',
    '1.e4 --', '1.e2e4', '1.e4 0-1 1-0', '1.e4 *\n[Event "next"]\n1.d4', '1.e4 *\n1.d4',
    '[Result "1-0"]\n1.e4 *','[Result "x"]\n1.e4','[Variant "Crazyhouse"]\n1.e4','[Event "x"]\n[Event "y"]\n1.e4',
    '1...e4', '1.e4 2...e5', '1.e4 1.d5', '1.e4 2.', '1.e4 1... *', '2.e4', '1.e4 1... 1... e5']) {
    assert.throws(()=>game(s));
  }
});

test('custom starting FEN must have six coherent fields and clocks', () => {
  for (const s of ['[SetUp "1"]\n1.e4', '[SetUp "0"]\n[FEN "'+DEFAULT_POSITION+'"]\n1.e4',
    setup('4k3/8/8/8/8/8/8/4K3 w - -', '1.Kd2'), setup('4k3/8/8/8/8/8/8/4K3 w - - 0junk 1','1.Kd2'),
    setup('4k3/8/8/8/8/8/8/4K3 w - - 0 99999999999999999','Kd2')]) assert.throws(()=>game(s),/FEN/);
});

test('reject impossible custom castling/ep rights even when chess.js would permit phantom moves', () => {
  for (const [fen, san] of [
    ['4k3/8/8/8/8/8/8/4K3 w K - 0 1','1.O-O'],
    ['4k3/8/8/8/8/8/4K3/7R w K - 0 1','1.O-O'],
    ['4k3/8/8/4P3/8/8/8/4K3 w - d6 0 2','2.exd6'],
    ['4k3/3p4/8/3pP3/8/8/8/4K3 w - d6 0 2','2.exd6'],
    ['4k3/8/8/8/8/8/4R3/4K3 w - - 0 1','1.Rxe8'],
  ]) assert.throws(()=>game(setup(fen,san)),/Invalid starting FEN/);
  const proper='4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2';
  assert.equal(last(setup(proper,'2.exd6')).fen,'4k3/8/3P4/8/8/8/8/4K3 b - - 0 2');
});

test('bounds input by UTF-8 bytes and variation nesting, not string length alone', () => {
  assert.throws(()=>game('1.e4 {'+'é'.repeat(MAX_PGN_BYTES/2)+'}'),/too large/);
  const body='1.e4 {'+'x'.repeat(MAX_PGN_BYTES-7)+'}';
  assert.equal(Buffer.byteLength(body),MAX_PGN_BYTES);
  assert.equal(game(body).moves.length,1);
  assert.throws(()=>game('1.e4 '+'('.repeat(65)+'c5'+')'.repeat(65)),/too deep/);
});

test('enforces a mainline limit without retaining variations', () => {
  const plies='Nf3 Nf6 Ng1 Ng8 '.repeat(MAX_PGN_PLIES/4);
  assert.equal(game(plies+'*').moves.length,MAX_PGN_PLIES);
  assert.throws(()=>game(plies+'Nf3 *'),/at most 1,024/);
});

test('uses shared material validation for custom FEN but permits genuine promotions', () => {
  const impossible='4k3/8/8/8/8/8/PPPPPPPP/QQ2K3 w - - 0 1';
  const promoted='4k3/8/8/8/8/Q7/1PPPPPPP/3QK3 w - - 0 1';
  assert.throws(()=>game(setup(impossible,'1.Qb3')), /Invalid starting FEN/);
  assert.equal(last(setup(promoted,'1.Qb3')).fen,'4k3/8/8/8/8/1Q6/1PPPPPPP/3QK3 b - - 1 1');
});