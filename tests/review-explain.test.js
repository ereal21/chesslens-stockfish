'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { explainMove, explainPosition, summarizeReview } = require('../src/review-explain');

function row(board, san, fields = {}) {
  const beforeFen = board.fen(), m = board.move(san, { strict: true });
  const playedUci = m.from + m.to + (m.promotion || '');
  return { beforeFen, afterFen: board.fen(), san: m.san, color: m.color, playedUci,
    bestUci: playedUci, bestSan: m.san, quality: 'best', depth: 10,
    playedLine: [m.san], ...fields };
}
const content = r => [r.headline, ...r.facts, ...r.details].join(' ');
const cp = value => ({ type: 'cp', value });
const mate = value => ({ type: 'mate', value });

test('position notes count actual legal moves; material is explicitly separate from evaluation', () => {
  const first = explainPosition(new Chess().fen());
  assert.equal(first.status, 'active');
  assert.equal(first.legalMoves, 20);
  assert.deepEqual(first.material, { white: 39, black: 39, balance: 0 });
  assert.match(first.details.join(' '), /not an engine evaluation/);
  const sparse = explainPosition('6k1/8/8/8/8/8/8/4K2R b - - 0 1');
  assert.equal(sparse.material.balance, 5);
  assert.match(sparse.headline, /Black to move/);
  assert.match(sparse.details.join(' '), /White leads by 5 material points/);
});

test('checkmate/stalemate and fifty-move claim do not invent a winner', () => {
  for (const [fen, expected] of [
    ['7k/6Q1/6K1/8/8/8/8/8 b - - 0 1','checkmate'],
    ['7k/5Q2/6K1/8/8/8/8/8 b - - 0 1','stalemate'],
    ['7k/8/6K1/8/8/8/8/8 b - - 0 1', 'insufficient-material'],
    ['6k1/8/8/8/8/8/8/4K2R b - - 100 51','fifty-move'],
  ]) assert.equal(explainPosition(fen).status, expected);
  const failed = explainPosition('PRIVATE_NAME!');
  assert.equal(failed.status, 'invalid');
  assert.doesNotMatch(JSON.stringify(failed), /PRIVATE_NAME/);
});

test('actual castle and en passant use the rook and capture squares', () => {
  const b = new Chess('r3k3/3p2P1/8/4P3/6B1/8/8/4K2R w K - 0 1');
  const castle = content(explainMove(row(b, 'O-O')));
  assert.match(castle, /king moved from e1 to g1, and the rook moved from h1 to f1/);
  b.move('d5');
  const ep = content(explainMove(row(b, 'exd6')));
  assert.match(ep, /en passant on d6/);
  assert.match(ep, /captured pawn was on d5/);
  b.move('Ra7');
  const promo = content(explainMove(row(b, 'g8=Q#')));
  assert.match(promo, /promoted to a queen on g8/);
  assert.match(promo, /Checkmate/);
});

test('underpromotion and a sole legal answer to check follow the actual board', () => {
  const b = new Chess('7k/1P6/5K2/8/8/8/8/8 w - - 0 1');
  assert.match(content(explainMove(row(b,'b8=N'))), /promoted to a knight on b8/);
  const c = new Chess('7k/8/5KQ1/8/8/8/8/8 w - - 0 1');
  assert.match(content(explainMove(row(c,'Qe8+'))), /Kh7 is the only legal reply/);
});

test('new attacks are named and not called forced wins', () => {
  const b = new Chess('7k/1q3r2/8/8/4N3/8/8/K7 w - - 0 1');
  const notes = content(explainMove(row(b, 'Nd6')));
  assert.match(notes, /attacks the queen on b7 and the rook on f7/);
  assert.match(notes, /does not guarantee a safe capture/);
});

test('material captured, mate threat and alternative variation refer to actual replayable plies', () => {
  const b = new Chess();
  for (const m of ['e4','e5','Bc4','Nc6','Qh5']) b.move(m);
  const r = row(b,'Nf6', {quality:'allowed-mate', bestUci:'g7g6', bestSan:'g6',
    bestScore:cp(30), playedScore:mate(-1), cpLoss:null,
    playedLine:['Nf6','Qxf7#'], bestLine:['g6','Qf3']});
  const t = content(explainMove(r));
  assert.match(t, /forced mate for White/); // Black was the player, not the winning side
  assert.match(t, /Qxf7#, which captures the pawn on f7 and delivers checkmate/);
  assert.match(t, /3\.\.\. g6 4\. Qf3/);
  assert.doesNotMatch(t, /pawn units/);
});

test('centipawns are mover-relative; missing scores or bad lines do not invent an assessment', () => {
  const b = new Chess(); b.move('e4');
  const r = row(b,'e5',{quality:'inaccuracy',bestUci:'c7c5',bestSan:'c5',bestScore:cp(10),playedScore:cp(-75),
    cpLoss:85,playedLine:['e5','Nf3'],bestLine:['c5','Nf3']});
  const d = explainMove(r).details.join(' ');
  assert.match(d, /0\.85 pawn units for Black/);
  assert.match(d, /1\.\.\. c5 2\. Nf3/);
  const bad = explainMove({...r,bestLine:['e5','Nf3'],playedLine:['e5','PRIVATE']});
  assert.doesNotMatch(bad.details.join(' '), /One possible|PRIVATE/);
  const unknown = explainMove({...r,quality:'unscored'});
  assert.match(unknown.details.join(' '), /No comparable engine score/);
  assert.doesNotMatch(unknown.details.join(' '), /0\.85|alternative|preferred/);
});

test('missed mate uses root player POV for Black, not arbitrary centipawn penalties', () => {
  const b = new Chess();
  for (const m of ['f3','e5','g4']) b.move(m);
  const t = content(explainMove(row(b,'Nc6', {quality:'missed-mate',bestUci:'d8h4',bestScore:mate(1),playedScore:cp(30)})));
  assert.match(t,/forced mate for Black beginning with Qh4#/);
  assert.doesNotMatch(t,/pawn units/);
});

test('unknown or inconsistent snapshots produce private-safe fallback', () => {
  const r = row(new Chess(), 'e4');
  for (const broken of [{...r,afterFen:r.beforeFen}, {...r,san:'PRIVATE_COMMENT'}, {...r,playedUci:'e7e5'}]) {
    const notes = explainMove(broken);
    assert.equal(notes.headline, 'Move notes unavailable');
    assert.doesNotMatch(JSON.stringify(notes),/PRIVATE_COMMENT/);
  }
});

test('partial summary counts by mover only, ranks real opportunities, and does not double-count plies', () => {
  const rows = [
    {ply:2, color:'b', quality:'blunder', cpLoss:320},
    {ply:1, color:'w', quality:'best', cpLoss:0},
    {ply:3, color:'w', quality:'unscored', cpLoss:null},
    {ply:4, color:'b', quality:'allowed-mate', cpLoss:null},
    {ply:5, color:'w', quality:'inaccuracy', cpLoss:60},
    {ply:6, color:'b', quality:'mistake', cpLoss:115},
    {ply:6, color:'b', quality:'mistake', cpLoss:115}];
  const s = summarizeReview(rows);
  assert.equal(s.reviewed,6); assert.equal(s.scored,5); assert.equal(s.unscored,1);
  assert.deepEqual(s.turningPoints,[4,2,6]);
  assert.deepEqual(s.counts.w,{best:1,unscored:1,inaccuracy:1});
  assert.deepEqual(s.counts.b,{blunder:1,'allowed-mate':1,mistake:1});
  assert.deepEqual(summarizeReview([]).turningPoints,[]);
});

test('a sole legal reply to dead material proves a draw independently of engine PV or metadata', () => {
  const b = new Chess('7k/8/5KQ1/8/8/8/8/8 w - - 0 1');
  const r = row(b,'Qg8+', {quality:'missed-mate', bestUci:'g6g7', bestSan:'Qg7#', bestScore:mate(1), playedScore:cp(0),
    cpLoss:null, playedLine:['Qg8+'], bestLine:['Qg7#'], forcedDrawReply:{san:'PRIVATE_ANNOTATION', reason:'not-a-proof'}});
  const t = content(explainMove(r));
  assert.match(t, /Kxg8 is the only legal reply/);
  assert.match(t, /captures the queen on g8/);
  assert.match(t, /insufficient material for checkmate: a forced draw proved by the board/);
  assert.match(t, /recorded move instead leads to the draw proved above/);
  assert.doesNotMatch(t, /did not find a forced mate|A possible reply|PRIVATE_ANNOTATION/);
  const c = new Chess('7k/8/5KQ1/8/8/8/8/8 w - - 0 1');
  const notDraw = content(explainMove(row(c,'Qe8+', {forcedDrawReply:{san:'Kh7',reason:'insufficient-material'}})));
  assert.match(notDraw, /Kh7 is the only legal reply/);
  assert.doesNotMatch(notDraw, /draw proved by the board/);
});
