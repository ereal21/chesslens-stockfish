// Offline microbenchmark: no screenshots, game server, engine, or saved user data.
const { performance } = require('node:perf_hooks');
const { Chess } = require('chess.js');
const { resolvePosition } = require(process.argv.includes('--packaged') ? '../dist/Chess Capture/resources/app/src/position' : '../src/position');
const { squaresOf } = require('../tests/fixture');
const assert = require('node:assert/strict');

function scenario(name, previousFen, moves) {
  const b = new Chess(previousFen);
  for (const move of moves) b.move(move);
  return { name, args: { squares:squaresOf(b.fen()), previousFen, tracking:true }, expected:b.fen() };
}
const opening = new Chess();
for (const san of ['e4','e5','Nf3','Nc6','Bc4','Nf6']) opening.move(san);
const mid = opening.fen();
const scenarios = [scenario('unchanged', mid, []), scenario('one castle', mid, ['O-O']),
  scenario('castle and skipped reply', mid, ['O-O','Bc5'])];
function time(entry) {
  const start = performance.now();
  const actual = resolvePosition(entry.args);
  const elapsed = performance.now() - start;
  assert.equal(actual.fen, entry.expected);
  return elapsed;
}
for (const entry of scenarios) {
  for (let n=0;n<3;n++) time(entry);
  const times = Array.from({length:15}, () => time(entry)).sort((a,b) => a-b);
  console.log(entry.name + ': median ' + times[7].toFixed(2) + ' ms (15 runs, same board, tracking only)');
}
