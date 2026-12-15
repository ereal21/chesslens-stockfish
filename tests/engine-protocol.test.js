const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { analyse, shutdown } = require('../src/engine');

test('persistent UCI worker returns three ranked candidates from comparable depth', {skip: process.platform === 'win32'}, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-uci-'));
  try {
    const dir = path.join(root, 'engine'); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir,'manifest.json'), JSON.stringify({executable:'mock'}));
    fs.writeFileSync(path.join(dir,'mock'), `#!/usr/bin/env node
const r=require('node:readline').createInterface({input:process.stdin}); let n=0;
r.on('line',s=>{if(s==='uci')console.log('uciok');if(s==='isready')console.log('readyok');if(s.startsWith('go ')){n++;for(let i=1;i<=3;i++)console.log('info depth '+(n+5)+' multipv '+i+' score cp '+(40-i*10)+' pv '+['e2e4','d2d4','g1f3'][i-1]);console.log('info depth 99 multipv 1 score cp 99 lowerbound pv d2d4');console.log('bestmove e2e4');}});
`, {mode:0o755});
    const a = await analyse(root,'test',100), b = await analyse(root,'test',100);
    assert.deepEqual(a.candidates.map(m=>m.bestmove), ['e2e4','d2d4','g1f3']);
    assert.equal(a.depth,6); assert.equal(b.depth,7); assert.equal(b.bestmove,'e2e4');
  } finally { shutdown(); fs.rmSync(root,{recursive:true,force:true}); }
});

test('partial final iteration retains distinct alternatives from completed depth', {skip: process.platform === 'win32'}, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-uci-partial-'));
  try {
    const dir = path.join(root, 'engine'); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({executable:'mock'}));
    fs.writeFileSync(path.join(dir, 'mock'), `#!/usr/bin/env node
const r=require('node:readline').createInterface({input:process.stdin});
r.on('line',s=>{if(s==='uci')console.log('uciok');if(s==='isready')console.log('readyok');if(s.startsWith('go ')){for(let i=1;i<=3;i++)console.log('info depth 5 multipv '+i+' score cp '+(40-i*10)+' pv '+['e2e4','d2d4','g1f3'][i-1]);console.log('info depth 6 multipv 1 score cp 42 pv c2c4');console.log('bestmove c2c4');}});
`, {mode:0o755});
    const result = await analyse(root, 'test', 100);
    assert.deepEqual(result.candidates.map(m=>m.bestmove), ['c2c4','e2e4','d2d4']);
    assert.equal(result.bestmove, 'c2c4');
  } finally { shutdown(); fs.rmSync(root,{recursive:true,force:true}); }
});
