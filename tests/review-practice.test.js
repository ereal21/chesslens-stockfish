'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { buildDrills, assessDrill, serializeReview } = require('../src/review-practice');

const cp = value => ({ type: 'cp', value });
const mate = value => ({ type: 'mate', value });
function row(fen, played, suggested, fields = {}) {
  const b = new Chess(fen), a = new Chess(fen);
  const moveNumber = b.moveNumber(), color = b.turn(), beforeFen = b.fen();
  const actual = b.move(played, {strict:true}), best = a.move(suggested, {strict:true});
  return { ply: 1, color, moveNumber, san: actual.san, playedUci: actual.lan,
    beforeFen, afterFen: b.fen(), bestSan: best.san, bestUci: best.lan,
    playedScore: cp(-100), bestScore: cp(50), cpLoss: 150, quality: 'mistake',
    depth: 11, comparison: 'same-root-pair', bestLine: [best.san], playedLine: [actual.san], ...fields };
}
const opening = new Chess().fen();
const mateFen = '7k/8/5KQ1/8/8/8/8/6R1 w - - 0 1';
const missedMate = fields => row(mateFen, 'Ke7', 'Qg7#', {
  bestScore: mate(1), playedScore: cp(900), cpLoss: null, quality:'missed-mate', ...fields
});
const cpRow = fields => row(opening,'d4','e4',fields);

test('make a drill from a verified comparison: prompt has no answer and original position stays untouched', () => {
  const r = cpRow({bestLine:['e4','e5','Nf3']});
  const untouched = JSON.stringify(r);
  const drills = buildDrills([r]);
  assert.equal(drills.length, 1);
  const [d] = drills;
  assert.equal(d.positionFen, opening);
  assert.equal(d.kind, 'compare');
  assert.match(d.prompt, /^White to move/);
  assert.doesNotMatch(d.prompt, /e4|d4/);
  assert.equal(d.solution.san, 'e4');
  assert.equal(d.solution.uci, 'e2e4');
  assert.equal(d.solution.actualSan, 'd4');
  assert.deepEqual(d.solution.line, ['e4','e5','Nf3']);
  assert.ok(d.solution.explanation.headline);
  assert.equal(JSON.stringify(r), untouched);
});

test('SAN and UCI matches are a reference match, and other legal choices remain ungraded', () => {
  const [d] = buildDrills([cpRow({})]);
  const first = assessDrill(d, 'e4'), second = assessDrill(d,'e2e4');
  assert.deepEqual(first, second);
  assert.equal(first.legal,true);
  assert.equal(first.match,true);
  assert.equal(first.solved,null);
  assert.match(first.message,/matches the recorded engine choice/);
  const alt = assessDrill(d,'c4');
  assert.equal(alt.legal,true);
  assert.equal(alt.match,false);
  assert.equal(alt.solved,null);
  assert.match(alt.message,/not graded/);
  assert.equal(assessDrill(d,'Qh5').legal, false);
  assert.equal(assessDrill(d,'\n<script>').legal,false);
  assert.equal(d.positionFen, opening);
});

test('all legal checkmates-in-one count equally, not merely Stockfish first choice', () => {
  const [d] = buildDrills([missedMate({})]);
  assert.equal(d.kind,'mate-in-one');
  assert.match(d.prompt,/checkmate in one move/);
  assert.doesNotMatch(d.prompt,/Qg7|Ke7/);
  assert.ok(d.solution.solutions.length > 1);
  for (const move of d.solution.solutions) {
    for (const attempt of [move.san, move.uci]) {
      const result = assessDrill(d,attempt);
      assert.equal(result.legal,true);
      assert.equal(result.match,true);
      assert.equal(result.solved,true);
    }
  }
  const attempt = assessDrill(d,'Ke7');
  assert.equal(attempt.status,'not-mate');
  assert.equal(attempt.legal,true);
  assert.equal(attempt.solved,false);
});

test('unscored, bound, equal, inconsistent, long-mate, allowed-mate and invalid positions cannot become puzzles', () => {
  for (const r of [
    cpRow({quality:'unscored'}),
    cpRow({bestScore:{...cp(50),bound:'lower'}}),
    cpRow({bestScore:cp(-100),cpLoss:0,quality:'close'}),
    cpRow({cpLoss:300,quality:'blunder'}), // Scores and label must agree.
    cpRow({comparison:'searches-disagree'}),
    cpRow({depth:0}),
    cpRow({beforeFen:'private text'}),
    cpRow({afterFen:opening}),
    cpRow({bestSan:'PRIVATE_PATH'}),
    missedMate({bestScore:mate(3)}),
    missedMate({quality:'allowed-mate',bestScore:cp(100),playedScore:mate(-1)}),
    missedMate({bestUci:'g6g5',bestSan:'Qg5'}), // Not a mate-in-one.
  ]) assert.deepEqual(buildDrills([r]),[], JSON.stringify(r));
});

test('drills rank verified mate opportunities then greatest numeric losses, ignoring duplicates', () => {
  const a = cpRow({ply:3,bestScore:cp(300), cpLoss:400, quality:'blunder'});
  const b = cpRow({ply:4,bestScore:cp(20), cpLoss:120});
  const c = cpRow({ply:6,bestScore:cp(-40), cpLoss:60, quality:'inaccuracy'});
  assert.deepEqual(buildDrills([a,b,a,c,missedMate({ply:8})]).map(d=>d.ply),[8,3,4]);
  assert.deepEqual(buildDrills([]),[]);
});

test('castling and underpromotions use standard legal move encodings', () => {
  const [castle] = buildDrills([row('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1','Ra2','O-O')]);
  assert.equal(assessDrill(castle,'0-0').san,'O-O');
  assert.equal(assessDrill(castle,'e1g1').match,true);
  assert.equal(assessDrill(castle,'O-O-O').status,'alternative');
  const [promotion] = buildDrills([row('7k/1P6/5K2/8/8/8/8/r7 w - - 0 1','b8=Q','b8=N')]);
  assert.equal(assessDrill(promotion,'b7b8n').match,true);
  assert.equal(assessDrill(promotion,'b8=N').match,true);
  assert.equal(assessDrill(promotion,'b7b8q').status,'alternative');
  // Promotion must name a legal piece.
  assert.equal(assessDrill(promotion,'b7b8k').legal,false);
});

test('report recomputes legal move notes and cannot include imported metadata, fake notes, comments or paths', () => {
  const r = cpRow({
    ply:2, headers:{White:'SECRET_PLAYER'}, path:'C:\\SECRET_PATH\\secret.pgn',
    comment:'SECRET_COMMENT', explanation:{headline:'SECRET_EXPLANATION'},
    bestLine:['e4','e5','SECRET_PATH'],
    playedLine:['d4','d5','SECRET_COMMENT']
  });
  const md = serializeReview([r, {...r, ply:3, san:'SECRET_SAN'}], {format:'markdown',total:7,status:'canceled'});
  assert.match(md,/^# ChessLens game review/);
  assert.match(md,/Reviewed: 1 of 7 half-moves; 1 scored/);
  assert.match(md,/partial report/);
  assert.match(md,/### 1\. d4 \(mistake\)/);
  assert.match(md,/1\.50 pawn units for White/);
  assert.match(md,/Possible engine line: e4 e5/);
  assert.doesNotMatch(md,/SECRET_|<script>|http:\/\/|https:\/\//);
  const txt = serializeReview([r],{format:'text'});
  assert.match(txt,/^ChessLens game review/);
  assert.doesNotMatch(txt,/^#+ /m);
});

test('report retains mover perspective, labels unscored rows and leaves mate symbolic', () => {
  const b = new Chess(); b.move('e4');
  const black = row(b.fen(),'e5','c5',{ply:2,bestScore:cp(30),playedScore:cp(-90),cpLoss:120});
  const md = serializeReview([black,missedMate({ply:8}),cpRow({ply:1,quality:'unscored'})]);
  assert.match(md,/1\. e4|1\. d4: unscored/);
  assert.match(md,/1\.\.\. e5: mistake; played -0\.90, engine c5 \+0\.30/);
  assert.match(md,/1\.20 pawn units for Black/);
  assert.match(md,/engine Qg7# \+M1/);
  assert.match(md,/forced mate for White/);
  assert.match(md,/M means mate/);
  assert.match(serializeReview([]),/No verified moves to export/);
});

test('report verifies the forced draw from the position rather than trusting notes or a stale search score', () => {
  const r = row('7k/8/5KQ1/8/8/8/8/8 w - - 0 1', 'Qg8+', 'Qg7#', {
    quality:'missed-mate', bestScore:mate(1), playedScore:cp(900), cpLoss:null,
    playedLine:['Qg8+'], forcedDrawReply:{san:'PRIVATE_REPLY', reason:'private_reason'}
  });
  const md = serializeReview([r]);
  assert.match(md, /Kxg8 is the only legal reply, captures the queen on g8, and leads to insufficient material for checkmate/);
  assert.match(md, /played 0\.00, engine Qg7# \+M1/);
  assert.doesNotMatch(md, /did not find a forced mate|PRIVATE_REPLY|private_reason|played \+9\.00/);
  const partial = serializeReview([{...r,quality:'unscored',bestScore:null,comparison:'incomplete'}]);
  assert.match(partial,/unscored; played draw proved: 0\.00/);
  assert.match(partial,/Board proof: Kxg8 is the only legal reply/);
});
