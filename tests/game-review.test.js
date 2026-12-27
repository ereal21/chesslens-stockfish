'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { Chess } = require('chess.js');
const { parsePgn } = require('../src/pgn');
const { createUciSession } = require('../src/engine');
const { reviewGame, reviewWith, assessment, whitePerspective } = require('../src/game-review');
const root = path.resolve(__dirname, '..');
const cp = value => ({ type:'cp', value }), mate = value => ({ type:'mate', value });
const candidate = (move, score, depth=9, ...next) => ({ bestmove: move, score, depth, pv: [move, ...next] });
const result = (...candidates) => ({ bestmove:candidates[0]?.bestmove, candidates });
function simulated(responses) {
  const calls = []; let closed = false;
  return { calls, get closed() { return closed; }, create: () => ({
    async search(fen, ms, count, opts) {
      calls.push({fen,ms,count,...opts,history:[...opts.history]});
      if (!responses.length) throw Error('unexpected search');
      return responses.shift();
    }, close() { closed = true; }
  }) };
}

test('loss thresholds, bounds and mate transitions are not guessed or converted', () => {
  for (const [loss, label] of [[0,'close'],[49,'close'],[50,'inaccuracy'],[99,'inaccuracy'],[100,'mistake'],[199,'mistake'],[200,'blunder']]) {
    assert.deepEqual(assessment(cp(10), cp(10-loss), false), { quality:label, cpLoss:loss });
  }
  assert.deepEqual(assessment(cp(10),cp(10),true), {quality:'best',cpLoss:0});
  for (const [best, played, quality] of [
    [cp(5),mate(-1),'allowed-mate'],[mate(2),mate(-3),'allowed-mate'],[mate(2),cp(5),'missed-mate'],
    [mate(-2),mate(-1),'mate-line'],[cp(0),mate(2),'unscored'],[cp(2),cp(3),'unscored'],
    [cp(5),{...cp(1),bound:'lowerbound'},'unscored'],[null,cp(5),'unscored'],[mate(0),cp(0),'unscored']
  ]) assert.deepEqual(assessment(best,played,false), {quality,cpLoss:null});
  assert.deepEqual(whitePerspective(cp(-45),'b'),cp(45));
  assert.deepEqual(whitePerspective(mate(1),'b'),mate(-1));
  assert.deepEqual(whitePerspective(cp(0),'b'),cp(0));
  assert.equal(whitePerspective(null,'b'),null);
});

test('same-root forced pair uses replayed prefix, legal SAN and shared iteration; Black score is converted once', async () => {
  const game = parsePgn('1. e4 e5 *');
  const sim = simulated([
    result(candidate('d2d4',cp(32),8)),
    result(candidate('d2d4',cp(45),8,'d7d5'),candidate('e2e4',cp(-60),8,'e7e5','a1a8')),
    result(candidate('e7e5',cp(-30),9,'g1f3'))
  ]), progress = [];
  const review = await reviewWith(root,game,{onProgress:x=>progress.push([x.completed,x.total,x.row.san])},sim.create);
  assert.equal(review.status,'complete'); assert.equal(review.completed,2); assert.equal(sim.closed,true);
  assert.deepEqual(progress,[[1,2,'e4'],[2,2,'e5']]);
  assert.ok(sim.calls.every(c=>c.fen===game.startFen && c.exactRound));
  assert.deepEqual(sim.calls.map(c=>[c.count,c.history,c.depth,c.rootMoves]), [
    [1,[],9,undefined],[2,[],8,['d2d4','e2e4']],[1,['e2e4'],9,undefined]
  ]);
  const [a,b]=review.rows;
  assert.equal(a.cpLoss,105); assert.equal(a.quality,'mistake'); assert.deepEqual(a.whiteScore,cp(-60));
  assert.equal(a.depth,8); assert.deepEqual(a.bestLine,['d4','d5']); assert.deepEqual(a.playedLine,['e4','e5']);
  assert.equal(b.quality,'best'); assert.deepEqual(b.whiteScore,cp(30)); assert.equal(b.beforeFen,a.afterFen);
});

test('incomplete, mismatched and reversed comparisons are visibly unscored', async () => {
  const d4 = candidate('d2d4',cp(25)), e4 = candidate('e2e4',cp(20)), game=parsePgn('1. e4 *');
  for (const [responses,reason] of [
    [[result()],'incomplete'],
    [[result(d4),result(d4)],'incomplete'],
    [[result(d4),result(d4,{...e4,depth:8})],'incomplete'],
    [[result(d4),result(e4,d4)],'searches-disagree'],
    [[result({...d4,pv:['a7a5']})],'incomplete']
  ]) {
    const row=(await reviewWith(root,game,{},simulated(responses).create)).rows[0];
    assert.equal(row.quality,'unscored'); assert.equal(row.cpLoss,null);
    assert.equal(row.whiteScore,null); assert.equal(row.comparison,reason);
  }
});

test('cancel and deadline close only the review child, retain finished rows and do not award pending moves', async () => {
  const game=parsePgn('1. e4 e5 *');
  const pre=new AbortController(); pre.abort();
  const stopped=await reviewWith(root,game,{signal:pre.signal},()=>{throw Error('must not launch');});
  assert.equal(stopped.status,'canceled'); assert.equal(stopped.completed,0);
  for (const timed of [false,true]) {
    const ctrl=new AbortController(); let pending,closed=false, count=0;
    const session={close(){closed=true; pending?.(Error('review process closed'));}, search(){
      if(++count===1) return Promise.resolve(result(candidate('e2e4',cp(15))));
      if (!timed) setImmediate(()=>ctrl.abort());
      return new Promise((resolve,reject)=>{pending=reject;});
    }};
    const review=await reviewWith(root,game,{signal:ctrl.signal},()=>session,{depth:9,ms:150,budget:timed?125:2000});
    assert.equal(review.status,timed?'budget':'canceled');assert.equal(review.completed,1); assert.equal(review.total,2);
    assert.equal(closed,true);assert.equal(count,2); assert.equal(review.rows[0].san,'e4');
  }
});

test('invalid PGN snapshots and unsupported modes are not accepted as engine positions', async () => {
  const game=parsePgn('1. e4 *'), sim=simulated([]);
  await assert.rejects(reviewWith(root,{...game,moves:[]},{},sim.create),/Import one valid PGN/);
  await assert.rejects(reviewWith(root,game,{mode:'other'},sim.create),/Unknown review mode/);
  game.moves[0].fen=game.startFen;
  await assert.rejects(reviewWith(root,game,{},sim.create),/does not match/);
  assert.equal(sim.calls.length,0); assert.equal(sim.closed,true);
});

test('strict UCI mode never combines partial, different-depth or bounded ranks; sends original FEN plus legal history', async t => {
  const proc=new EventEmitter(), writes=[];
  proc.stdin=new EventEmitter(); proc.stdin.write=s=>{writes.push(s.trimEnd());return true;};
  proc.stdout=new EventEmitter(); proc.stderr=new EventEmitter(); proc.kill=()=>{};
  const session=createUciSession('fixture',proc,{threads:1,hashMB:32}); t.after(()=>session.close());
  function send(...lines){proc.stdout.emit('data',Buffer.from(lines.join('\n')+'\n'));}
  send('uciok','readyok');
  const opts={depth:9,rootMoves:['d7d5','e7e5'],history:['e2e4'],exactRound:true};
  const fen=parsePgn('1. e4 *').startFen;
  for (const complete of [true,false]) {
    const work=session.search(fen,150,2,opts); await Promise.resolve();
    if(complete) send('info depth 7 multipv 1 score cp 20 pv d7d5','info depth 7 multipv 2 score cp 5 pv e7e5');
    send('info depth 8 multipv 1 score cp 44 pv d7d5','info depth 8 multipv 2 score cp 30 lowerbound pv e7e5',
      'info depth 9 multipv 2 score cp 12 pv e7e5','bestmove d7d5');
    const out=await work;
    assert.deepEqual(out.candidates.map(c=>[c.depth,c.score.value]),complete?[[7,20],[7,5]]:[]);
  }
  assert.ok(writes.includes('position fen '+fen+' moves e2e4'));
  assert.ok(writes.includes('go movetime 150 depth 9 searchmoves d7d5 e7e5'));
  assert.ok(writes.includes('setoption name Threads value 1'));assert.ok(writes.includes('setoption name Hash value 32'));
  await assert.rejects(session.search(fen,150,2,{...opts,history:['not-a-move']}),/Invalid bounded/);
  await assert.rejects(session.search(fen,150,2,{...opts,rootMoves:['d7d5','d7d5']}),/Invalid bounded/);
});

test('bundled Stockfish finds a missed mate, stops lines at a bare-kings draw and preserves mover signs', async () => {
  const tutorial=parsePgn('[SetUp "1"]\n[FEN "7k/8/5KQ1/8/8/8/8/8 w - - 0 1"]\n\n1. Qg8+ Kxg8 1/2-1/2');
  const [miss,draw]=(await reviewGame(root,tutorial)).rows;
  assert.equal(miss.bestSan,'Qg7#'); assert.equal(miss.quality,'missed-mate'); assert.equal(miss.cpLoss,null);
  assert.deepEqual(miss.playedLine,['Qg8+','Kxg8']);
  assert.deepEqual(miss.forcedDrawReply,{san:'Kxg8',reason:'insufficient-material'});
  assert.equal(miss.terminal,null); assert.deepEqual(miss.playedScore,cp(0)); assert.deepEqual(miss.whiteScore,cp(0));
  assert.equal(miss.afterFen,tutorial.moves[0].fen); assert.equal(draw.beforeFen,miss.afterFen);
  assert.equal(draw.terminal,'insufficient-material'); assert.deepEqual(draw.whiteScore,cp(0)); assert.deepEqual(draw.bestLine,['Kxg8']);
  const game=parsePgn('1. f3 e5 2. g4 Qh4# 0-1'), review=await reviewGame(root,game);
  const allow=review.rows[2], finish=review.rows[3];
  assert.equal(allow.quality,'allowed-mate'); assert.equal(allow.cpLoss,null);
  assert.equal(finish.quality,'best'); assert.equal(finish.terminal,'checkmate'); assert.equal(finish.cpLoss,null);
  assert.deepEqual(finish.whiteScore,mate(-1)); assert.equal(finish.bestSan,'Qh4#'); assert.deepEqual(finish.bestLine,['Qh4#']);
});

test('proved one-reply draw gets zero on both root alternatives, including incomplete reviews', async () => {
  const fen='7k/8/5KQ1/8/8/8/8/8 w - - 0 1', pgn=san=>parsePgn('[SetUp "1"]\n[FEN "'+fen+'"]\n\n1. '+san+' *');
  const played=pgn('Qg8+'), playedResult=candidate('g6g8',cp(51)), alternative=candidate('g6g7',mate(1));
  assert.deepEqual(new Chess(played.moves[0].fen).moves(),['Kxg8']);
  for (const [responses,label] of [[[result()],'unscored'],[[result(alternative),result(alternative,playedResult)],'missed-mate']]) {
    const row=(await reviewWith(root,played,{},simulated(responses).create)).rows[0];
    assert.equal(row.quality,label); assert.equal(row.cpLoss,null); assert.equal(row.terminal,null);
    assert.deepEqual(row.forcedDrawReply,{san:'Kxg8',reason:'insufficient-material'});
    assert.deepEqual(row.playedScore,cp(0)); assert.deepEqual(row.whiteScore,cp(0));
    assert.deepEqual(row.playedLine,['Qg8+','Kxg8']);
    assert.equal(row.afterFen,played.moves[0].fen); // Proof must not advance imported game history.
  }
  const other=pgn('Qe4');
  const row=(await reviewWith(root,other,{},simulated([
    result(playedResult),result(playedResult,candidate('g6e4',cp(1)))
  ]).create)).rows[0];
  assert.deepEqual(row.bestForcedDrawReply,{san:'Kxg8',reason:'insufficient-material'});
  assert.deepEqual(row.bestScore,cp(0)); assert.deepEqual(row.bestLine,['Qg8+','Kxg8']);
  assert.equal(row.forcedDrawReply,null); assert.deepEqual(row.playedScore,cp(1));
  assert.equal(row.quality,'unscored'); assert.equal(row.cpLoss,null);
});

test('one optional drawing capture and claimable 50-move threshold do not prove a forced draw', async () => {
  for (const [fen,san,uci,candidates,draws] of [
    ['8/8/8/3k4/8/8/5Q2/6K1 w - - 0 1','Qd4+','f2d4',3,1],
    ['7k/p7/5KQ1/8/8/8/8/8 w - - 99 1','Qg8+','g6g8',1,0]
  ]) {
    const game=parsePgn('[SetUp "1"]\n[FEN "'+fen+'"]\n\n1. '+san+' *');
    const beforeReply=new Chess(game.moves[0].fen), replies=beforeReply.moves({verbose:true});
    assert.equal(replies.length,candidates);
    assert.equal(replies.filter(x=>new Chess(x.after).isInsufficientMaterial()).length,draws);
    const row=(await reviewWith(root,game,{},simulated([result(candidate(uci,cp(51)))]).create)).rows[0];
    assert.equal(row.terminal,null); assert.equal(row.forcedDrawReply,null); assert.equal(row.bestForcedDrawReply,null);
    assert.deepEqual(row.playedScore,cp(51)); assert.deepEqual(row.whiteScore,cp(51));
  }
});
