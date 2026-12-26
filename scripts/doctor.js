'use strict';
const path = require('node:path');
const {inspect} = require('./install-state');

function describe(s) {
  const bad = Object.entries(s.pieces).filter(([,state]) => state !== 'ok');
  const lines = [
    'ChessLens source-install check (offline; no files changed)',
    'Node: ' + s.nodeVersion + (s.nodeOk ? ' (supported)' : ' (requires 22.12 or newer)'),
    'Windows x64: ' + (s.supported ? 'ok' : 'unsupported platform'),
    'Chess library: ' + (s.chess ? 'ok' : 'missing or empty'),
    'Electron runtime: ' + s.electron,
    'Stockfish: ' + s.engine,
    'Neo capture references: ' + (12-bad.length) + '/12 readable' + (bad.length ? ' (' + bad.map(([k,v])=>k+': '+v).join(', ') + ')' : ''),
    'FEN study: ' + (s.study ? 'ready' : 'not ready'),
    'Screen capture: ' + (s.capture ? 'ready' : 'not ready')
  ];
  if (!s.chess || s.electron !== 'ok' || bad.some(([,v])=>v === 'decoder missing')) lines.push('Repair locked dependencies: npm.cmd ci, then npm.cmd run setup.');
  else if (s.engine !== 'ok') lines.push('Repair Stockfish: npm.cmd run setup:study (or npm.cmd run setup for capture).');
  else if (bad.length) lines.push('For screen capture, run npm.cmd run setup and restart. Missing artwork is expected in study-only mode.');
  lines.push('File checks only: no binaries were run. Open a sample position to verify analysis.');
  return lines.join('\n');
}
async function main(args) {
  if (args.some(x => x !== '--require-capture')) {console.error('Usage: npm.cmd run doctor [-- --require-capture]'); return 2;}
  const s = await inspect(path.resolve(__dirname, '..'));
  console.log(describe(s));
  return (args.includes('--require-capture') ? s.capture : s.study) ? 0 : 1;
}
if (require.main === module) main(process.argv.slice(2)).then(n=>{process.exitCode=n;},e=>{console.error(e.message);process.exitCode=2;});
module.exports = {describe, main};
