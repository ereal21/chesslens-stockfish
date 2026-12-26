const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUciSession } = require('../src/engine');

// Same I/O surface as a UCI child process, without depending on Unix shebangs.
function fixture(t) {
  const engine = new EventEmitter(), writes = [];
  engine.stdin = new EventEmitter();
  engine.stdin.write = data => { writes.push(data.trimEnd()); return true; };
  engine.stdout = new EventEmitter(); engine.stderr = new EventEmitter(); engine.kill = () => {};
  const session = createUciSession('fixture', engine);
  const chunk = s => engine.stdout.emit('data', Buffer.from(s));
  const emit = (...lines) => chunk(lines.join('\r\n') + '\r\n');
  const boot = () => { chunk('uc'); chunk('iok\r\n'); emit('readyok'); };
  const search = async (count, duration = 100) => {
    const promise = session.search('fixture', duration, count);
    await Promise.resolve();
    return { promise };
  };
  t.after(() => session.close());
  return { session, emit, boot, search, writes, chunk, engine };
}
function info(depth, rank, cp, pv) {
  return ['info depth', depth, 'multipv', rank, 'score cp', cp, 'pv', pv].join(' ');
}

test('study scores stay comparable while deeper same-root follow-ups survive a partial iteration', async t => {
  const f = fixture(t); f.boot();
  const { promise } = await f.search(3);
  f.emit(info(6,1,29,'e2e4 e7e5'), info(6,2,20,'d2d4 d7d5'), info(6,3,14,'g1f3 d7d5'),
    info(7,1,57,'e2e4 c7c5 g1f3'), 'info depth 99 multipv 2 score cp 999 lowerbound pv a2a4',
    'info string depth 100 multipv 1 score cp 999 pv h2h4', 'bestmove e2e4 ponder d7d5');
  const result = await promise;
  assert.deepEqual(result.candidates.map(c => [c.bestmove,c.depth,c.score.value]),
    [['e2e4',6,29], ['d2d4',6,20], ['g1f3',6,14]]);
  assert.deepEqual(result.pv, ['e2e4','c7c5','g1f3']);
  assert.equal(result.pvDepth, 7);
  assert.deepEqual(result.candidates[1].pv, ['d2d4','d7d5']);
});

test('same-depth restart with a duplicate rank cannot replace a finished five-way comparison', async t => {
  const f = fixture(t); f.boot(); const { promise } = await f.search(5);
  const roots = ['e2e4','d2d4','g1f3','c2c4','b1c3'];
  f.emit(...roots.map((root, n) => info(9,n+1,60-10*n,root)),
    info(9,1,99,'e2e4'), info(9,2,70,'e2e4'), info(9,99,999,'a2a3'),
    'bestmove e2e4 ponder c7c5');
  const result = await promise;
  assert.deepEqual(result.candidates.map(c => c.bestmove), roots);
  assert.equal(result.score.value, 60);
  assert.deepEqual(result.pv, ['e2e4','c7c5']);
});

test('actual final best first, alternatives backfilled when new best changes late', async t => {
  const f = fixture(t); f.boot(); const { promise } = await f.search(3);
  f.emit(info(4,1,70,'e2e4 e7e5'), info(4,2,50,'d2d4 d7d5'), info(4,3,35,'g1f3 g8f6'),
    'info\tdepth 5\tmultipv 1  score cp 77\tpv  c2c4   e7e5 g2g3  trailing text', 'bestmove c2c4');
  const result = await promise;
  assert.deepEqual(result.candidates.map(c => c.bestmove), ['c2c4','e2e4','d2d4']);
  assert.deepEqual(result.pv, ['c2c4','e7e5','g2g3']);
});

test('cancellation during engine startup issues no search command; repeated stop only sends once', async t => {
  const f = fixture(t);
  const stale = f.session.search('previous', 15000, 5);
  f.session.stop();
  const current = f.session.search('current', 100, 5);
  f.boot(); assert.equal((await stale).canceled, true);
  assert.deepEqual(f.writes.filter(x => x.startsWith('position fen')), ['position fen current']);
  f.session.stop(); f.session.stop();
  assert.equal(f.writes.filter(x => x === 'stop').length,1);
  f.emit('bestmove e2e4 ponder c7c5');
  assert.deepEqual((await current).pv,['e2e4','c7c5']);
});

test('warm searches reuse MultiPV, change it only on demand, and handle terminal/empty lines', async t => {
  const f = fixture(t); f.boot();
  for (const [count,terminal] of [[5,'0000'],[5,'(none)'],[1,'0000']]) {
    const { promise } = await f.search(count);
    f.emit('info depth 8 score cp 10 pv NOTAMOVE', 'bestmove ' + terminal);
    assert.deepEqual(await promise, { bestmove:terminal, candidates:[] });
  }
  assert.deepEqual(f.writes.filter(x => x.includes('MultiPV')), ['setoption name MultiPV value 5','setoption name MultiPV value 1']);
  assert.equal(f.writes.filter(x => x === 'ucinewgame').length, 1);
});

test('timeout configuration is bounded, no multiline FEN, malformed/upperbound moves ignored', async t => {
  const f = fixture(t); f.boot();
  await assert.rejects(f.session.search('bad\nfen', 400,3), /single-line FEN/);
  const { promise } = await f.search(5, 999999);
  f.emit('info depth 8 multipv 1 score cp 200 upperbound pv e2e4',
    'info depth 9 multipv 1 score cp 15 pv ----', 'bestmove a7a8q ponder a1b1');
  const result = await promise;
  assert.ok(f.writes.includes('go movetime 15000'));
  assert.equal(result.score,undefined);
  assert.deepEqual(result.pv, ['a7a8q','a1b1']);
});

test('unexpected engine exit rejects an active search and marks the session closed', async t => {
  const f = fixture(t); f.boot();
  const { promise } = await f.search(5);
  f.engine.emit('exit',3);
  await assert.rejects(promise,/Stockfish stopped/);
  assert.ok(f.session.closed);
});
